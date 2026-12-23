using MyStreamHistory.Shared.Api.Features;
using System.Text;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using MyStreamHistory.Gateway.Api.Extenstions;
using MyStreamHistory.Gateway.Api;
using MyStreamHistory.Gateway.Application.Options;
using MyStreamHistory.Shared.Api.Authorization;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Infrastructure;
using MyStreamHistory.Shared.Infrastructure.Logging;
using MyStreamHistory.Shared.Infrastructure.Transport;
using System.Threading.RateLimiting;

var builder = WebApplication.CreateBuilder(args);
builder.AddSentryObservability();
var twitchDataCollection = builder.AddTwitchDataCollectionFeature();

builder.Services.AddInfrastructure(builder.Configuration)
    .AddSerilog()
    .AddMassTransit()
    .AddTransportBus();

builder.Services.AddControllers();
builder.Services.AddAdminServiceAuthentication(builder.Configuration);
var contentServiceUrl = builder.Configuration["ContentService:BaseUrl"]
    ?? throw new InvalidOperationException("ContentService:BaseUrl is required.");
if (!Uri.TryCreate(contentServiceUrl, UriKind.Absolute, out var contentServiceUri)
    || (builder.Environment.IsProduction() && contentServiceUri.IsLoopback))
    throw new InvalidOperationException("ContentService:BaseUrl must point to the running Content Service.");
builder.Services.AddHttpClient("content", client =>
{
    client.BaseAddress = new Uri(contentServiceUrl.TrimEnd('/') + "/");
    client.Timeout = TimeSpan.FromSeconds(120);
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddHealthChecks();
builder.Services.AddSwaggerGen(option =>
{
    option.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        In = ParameterLocation.Header,
        Description = "Load JWT Token",
        Name = "Authorization",
        Type = SecuritySchemeType.Http,
        BearerFormat = "JWT",
        Scheme = "Bearer"
    });
    
    option.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        {
            new OpenApiSecurityScheme
            {
                Reference = new OpenApiReference
                {
                    Type = ReferenceType.SecurityScheme,
                    Id = "Bearer"
                }
            },
            Array.Empty<string>()
        }
    });
});

builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy =>
        policy
            .WithOrigins(
                "http://localhost:4200",
                "https://localhost:4200",
                "http://mystreamhistory.com",
                "https://mystreamhistory.com")
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials()
            .WithExposedHeaders("*")
        );
});

builder.Services.AddCors(o =>
{
    o.AddPolicy("ExtDev", p => p
        .WithOrigins("https://*.trycloudflare.com", "https://techrepublic-downtown-said-anywhere.trycloudflare.com", "https://0fowmr0pl34smxhy55n0wj5fx5o9mn.ext-twitch.tv")
        .SetIsOriginAllowedToAllowWildcardSubdomains()
        .AllowAnyHeader()
        .AllowAnyMethod());
});

builder.Services.AddMemoryCache();
builder.Services.AddScoped<MyStreamHistory.Gateway.Api.ProductActivity.ChannelActivityRecorder>();

builder.Services.AddAutoMapperProfiles()
    .AddMediatRHandlers();

builder.Services.AddSingleton(TimeProvider.System);

builder.Services.AddOptions<TwitchEventSubOptions>()
    .Bind(builder.Configuration.GetSection(TwitchEventSubOptions.SectionName))
    .ValidateDataAnnotations()
    .ValidateOnStart();

// Add JWT Authentication
builder.Services.AddAuthentication(options =>
    {
        options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
        options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
    })
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"],
            ValidAudience = builder.Configuration["Jwt:Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(
                Encoding.UTF8.GetBytes(builder.Configuration["Jwt:Key"]!))
        };
        
        // Handle authentication failures for refresh-token endpoint
        options.Events = new JwtBearerEvents
        {
            OnAuthenticationFailed = context =>
            {
                // For refresh-token endpoint, allow expired tokens
                if (context.Request.Path.StartsWithSegments("/auth/refresh-token"))
                {
                    // Only ignore lifetime validation errors
                    if (context.Exception is SecurityTokenExpiredException)
                    {
                        // Manually validate the expired token
                        var tokenHandler = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler();
                        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(builder.Configuration["Jwt:Key"]!));
                        
                        var validationParameters = new TokenValidationParameters
                        {
                            ValidateIssuer = true,
                            ValidateAudience = true,
                            ValidateLifetime = false, // Ignore expiration
                            ValidateIssuerSigningKey = true,
                            ValidIssuer = builder.Configuration["Jwt:Issuer"],
                            ValidAudience = builder.Configuration["Jwt:Audience"],
                            IssuerSigningKey = key
                        };
                        
                        try
                        {
                            var token = context.Request.Headers["Authorization"].ToString().Replace("Bearer ", "");
                            var principal = tokenHandler.ValidateToken(token, validationParameters, out _);
                            context.Principal = principal;
                            context.Success();
                        }
                        catch
                        {
                            // If validation fails for other reasons, keep the original failure
                        }
                    }
                }
                
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddRateLimiter(options =>
{
    options.AddPolicy(PolicyNames.DiagnosticsAdmin, httpContext =>
    {
        var permitLimit = builder.Configuration.GetValue<int?>("Diagnostics:RateLimit:PermitLimit") ?? 10;
        var windowMinutes = builder.Configuration.GetValue<int?>("Diagnostics:RateLimit:WindowMinutes") ?? 1;
        var partitionKey = httpContext.User.FindFirst("sub")?.Value
            ?? httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value
            ?? httpContext.Connection.RemoteIpAddress?.ToString()
            ?? "anonymous";

        return RateLimitPartition.GetFixedWindowLimiter(partitionKey, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permitLimit,
            Window = TimeSpan.FromMinutes(windowMinutes),
            QueueLimit = 0,
            AutoReplenishment = true
        });
    });
});

builder.Services.AddAuthorization(options =>
{
    options.AddPolicy(PolicyNames.AllowExpiredJwt, policy =>
    {
        policy.RequireAuthenticatedUser();
    });

    options.AddPolicy(PolicyNames.DiagnosticsAdmin, policy =>
    {
        policy.AddAuthenticationSchemes(AdminServiceAuthentication.Scheme);
        policy.RequireAuthenticatedUser();
        policy.RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.Diagnostics);
        policy.RequireAssertion(context =>
            !builder.Environment.IsProduction()
            || builder.Configuration.GetValue<bool>("Diagnostics:EnableInProduction"));
    });
    options.AddPolicy("AdminCommunityRead", policy => policy
        .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
        .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.CommunityRead));
    options.AddPolicy("AdminStreamsRead", policy => policy
        .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
        .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.StreamsRead));
    options.AddPolicy("AdminProductRead", policy => policy
        .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
        .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.ProductRead));
    options.AddPolicy("AdminBotsManage", policy => policy
        .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
        .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.BotsManage));
    options.AddPolicy("AdminGamesManage", policy => policy
        .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
        .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.GamesManage));
});

var app = builder.Build();
app.Logger.LogInformation("Twitch data collection enabled: {Enabled}", twitchDataCollection.Enabled);

app.UseForwardedHeaders();

// CORS должен быть ПЕРЕД Authentication/Authorization
// чтобы CORS заголовки добавлялись даже к 401 ответам
app.UseCors("Frontend");
app.UseCors("ExtDev");

app.UseRouting();
app.UseServiceMetrics("gateway");

app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

app.UseGlobalExceptionHandler();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseHsts();

app.MapControllers();
app.MapContentProxy();
app.MapHealthChecks("/health/live", new Microsoft.AspNetCore.Diagnostics.HealthChecks.HealthCheckOptions
{
    Predicate = _ => false
}).AllowAnonymous();
app.MapHealthChecks("/health/ready").AllowAnonymous();

app.Run();
