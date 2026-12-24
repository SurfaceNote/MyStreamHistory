using System.Text;
using MyStreamHistory.AuthService.Api.Consumers;
using MyStreamHistory.AuthService.Api.Extensions;
using MyStreamHistory.AuthService.Infrastructure.Persistence;
using MyStreamHistory.Shared.Api.Extensions;
using MyStreamHistory.Shared.Api.Features;
using MyStreamHistory.Shared.Infrastructure;
using MyStreamHistory.Shared.Infrastructure.Logging;
using MyStreamHistory.Shared.Infrastructure.Persistence;
using MyStreamHistory.Shared.Infrastructure.Persistence.UnitOfWork;
using MyStreamHistory.Shared.Infrastructure.Transport;

Console.OutputEncoding = Encoding.UTF8;

var builder = WebApplication.CreateBuilder(args);
builder.AddSentryObservability();
var twitchDataCollection = builder.AddTwitchDataCollectionFeature();

builder.Services.AddInfrastructure(builder.Configuration)
    .AddSerilog()
    .AddDbContext<AuthDbContext>()
    .AddUnitOfWork<AuthDbContext>()
    .AddMassTransit(configureConsumers: configurator =>
    {
        configurator.AddConsumer<TwitchAuthorizeConsumer>();
        configurator.AddConsumer<RefreshTokenConsumer>();
        configurator.AddConsumer<LogoutConsumer>();
        configurator.AddConsumer<GetNewUsersConsumer>();
        configurator.AddConsumer<GetAllUsersConsumer>();
        configurator.AddConsumer<GetUserByTwitchIdConsumer>();
        configurator.AddConsumer<GetTwitchAccessTokenConsumer>();
        configurator.AddConsumer<RefreshTwitchAccessTokenConsumer>();
        configurator.AddConsumer<GetAppAccessTokenConsumer>();
        configurator.AddConsumer<GetSocialLinksConsumer>();
        configurator.AddConsumer<GetSocialLinksByTwitchIdConsumer>();
        configurator.AddConsumer<UpdateSocialLinksConsumer>();
    });

builder.Services
    .AddApplicationServices()
    .AddAppOptions(builder.Configuration)
    .AddTwitchProfileSync(builder.Configuration, twitchDataCollection);
    
var app = builder.Build();

app.UseServiceMetrics("auth");
app.UseGlobalExceptionHandler();
app.UseAppExceptionHandler();

app.ApplyDatabaseMigrations<AuthDbContext>();

app.Run();
