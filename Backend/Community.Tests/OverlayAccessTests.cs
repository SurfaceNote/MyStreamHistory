using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using MyStreamHistory.Gateway.Api.Controllers;
using MyStreamHistory.Gateway.Api.ProductActivity;
using MyStreamHistory.Shared.Api.Authorization;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Overlay;
using MyStreamHistory.Shared.Base.Contracts.ProductActivity;
using Xunit;

namespace MyStreamHistory.Community.Tests;

public class OverlayAccessTests
{
    private const string Token = "abcdefghijklmnopqrstuvwxyz_-0123";

    [Fact]
    public async Task SettingsRequireSignInAndAlwaysUseTheOwnersChannel()
    {
        var bus = new OverlayBus();
        await using var app = await CreateApp(bus);
        using var client = app.GetTestClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/settings/overlay")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PutAsJsonAsync("/settings/overlay", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/settings/overlay/token", null)).StatusCode);
        Assert.Empty(bus.Requests);

        client.DefaultRequestHeaders.Authorization = new("Bearer", "owner");
        var read = await client.GetAsync("/settings/overlay?language=ru&streamerTwitchUserId=999");
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        Assert.True(read.Headers.CacheControl!.NoStore);
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync("/settings/overlay", new { rows = 5, stream = new { enabled = false, intervalMinutes = 60 }, streamerTwitchUserId = "999" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/settings/overlay/token", null)).StatusCode);

        Assert.Equal(("123", "ru"), (((GetOverlaySettingsRequest)bus.Requests[0]).StreamerTwitchUserId, ((GetOverlaySettingsRequest)bus.Requests[0]).Language));
        var update = (UpdateOverlaySettingsRequest)bus.Requests[1];
        Assert.Equal("123", update.StreamerTwitchUserId);
        Assert.Equal(5, update.Settings.Rows);
        Assert.False(update.Settings.Stream.Enabled);
        Assert.Equal("123", ((RotateOverlayTokenRequest)bus.Requests[2]).StreamerTwitchUserId);
    }

    [Fact]
    public async Task RejectedSettingsAreABadRequest()
    {
        await using var app = await CreateApp(new OverlayBus { SettingsError = "invalidOverlaySettings" });
        using var client = app.GetTestClient();
        client.DefaultRequestHeaders.Authorization = new("Bearer", "owner");
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync("/settings/overlay", new { rows = 7 })).StatusCode);
    }

    [Fact]
    public async Task TheLinkOpensTheOverlayWithoutSignIn_RecordsUsage_AndDoesNotRevealTheChannelOrToken()
    {
        var bus = new OverlayBus();
        await using var app = await CreateApp(bus);
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/overlay/" + Token);
        var body = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl!.NoStore);
        using var json = JsonDocument.Parse(body);
        Assert.True(json.RootElement.GetProperty("data").GetProperty("isLive").GetBoolean());
        Assert.Equal(10, json.RootElement.GetProperty("data").GetProperty("settings").GetProperty("stream").GetProperty("intervalMinutes").GetInt32());
        Assert.DoesNotContain("456", body);
        Assert.DoesNotContain(Token, body);
        var activity = Assert.Single(bus.Published.OfType<ChannelActivityObservedContract>());
        Assert.Equal((456, ChannelActivityKinds.Overlay), (activity.TwitchUserId, activity.Kind));

        foreach (var period in new[] { "stream", "month", "all" })
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/overlay/{Token}/top/{period}")).StatusCode);
            Assert.Equal(period, ((GetOverlayTopRequest)bus.Requests[^1]).Period);
        }
    }

    [Theory]
    [InlineData("/overlay/short")]
    [InlineData("/overlay/abcdefghijklmnopqrstuvwxyz_-0123extra")]
    [InlineData("/overlay/abcdefghijklmnopqrstuvwxyz_-01%2f")]
    [InlineData("/overlay/abcdefghijklmnopqrstuvwxyz_-0123/top/year")]
    public async Task MalformedLinksDoNotReachTheBus(string path)
    {
        var bus = new OverlayBus();
        await using var app = await CreateApp(bus);
        using var client = app.GetTestClient();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(path)).StatusCode);
        Assert.Empty(bus.Requests);
    }

    [Fact]
    public async Task ARevokedLinkIsNotFoundAndRecordsNoUsage()
    {
        var bus = new OverlayBus { Found = false };
        await using var app = await CreateApp(bus);
        using var client = app.GetTestClient();
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/overlay/" + Token)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync($"/overlay/{Token}/top/all")).StatusCode);
        Assert.Empty(bus.Published);
    }

    [Fact]
    public async Task AdminSeesAnyChannelsOverlayWithoutTheTokenOrUsageRecords()
    {
        var bus = new OverlayBus();
        await using var app = await CreateApp(bus);
        using var client = app.GetTestClient();
        const string path = "/admin/product/channels/456/overlay";

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(path)).StatusCode);
        client.DefaultRequestHeaders.Authorization = new("Bearer", "owner");
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(path)).StatusCode);
        client.DefaultRequestHeaders.Authorization = new("Bearer", Credentials.Issue("operator", AdminServiceAuthentication.CommunityRead));
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync(path + "/top/all")).StatusCode);
        Assert.Empty(bus.Requests);

        client.DefaultRequestHeaders.Authorization = new("Bearer", Credentials.Issue("operator", AdminServiceAuthentication.ProductRead));
        var response = await client.GetAsync(path);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl!.NoStore);
        Assert.DoesNotContain("token", await response.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal("456", ((GetChannelOverlayRequest)bus.Requests[^1]).StreamerTwitchUserId);
        foreach (var period in new[] { "stream", "month", "all" })
        {
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{path}/top/{period}")).StatusCode);
            var request = (GetChannelOverlayTopRequest)bus.Requests[^1];
            Assert.Equal(("456", period), (request.StreamerTwitchUserId, request.Period));
        }
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(path + "/top/year")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/admin/product/channels/0/overlay")).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await client.PutAsJsonAsync(path, new { rows = 3 })).StatusCode);
        Assert.Empty(bus.Published);
    }

    private static readonly AdminServiceCredentials Credentials = new(new string('k', 64), "mystreamhistory-admin", "mystreamhistory-internal-admin");

    private static async Task<WebApplication> CreateApp(OverlayBus bus)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Logging.ClearProviders();
        builder.Services.AddSingleton<ITransportBus>(bus);
        builder.Services.AddMemoryCache();
        builder.Services.AddScoped<ChannelActivityRecorder>();
        builder.Services.AddControllers().AddApplicationPart(typeof(OverlayController).Assembly);
        builder.Services.AddAuthentication("Tests").AddScheme<AuthenticationSchemeOptions, OwnerHandler>("Tests", _ => { });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?> { ["AdminServiceAuth:Key"] = Credentials.Key });
        builder.Services.AddAdminServiceAuthentication(builder.Configuration);
        builder.Services.AddAuthorization(options => options.AddPolicy("AdminProductRead", policy => policy
            .AddAuthenticationSchemes(AdminServiceAuthentication.Scheme).RequireAuthenticatedUser()
            .RequireClaim(AdminServiceAuthentication.PermissionClaim, AdminServiceAuthentication.ProductRead)));
        var app = builder.Build();
        app.UseAuthentication(); app.UseAuthorization(); app.MapControllers();
        await app.StartAsync();
        return app;
    }

    private sealed class OwnerHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (string.IsNullOrEmpty(Request.Headers.Authorization.ToString())) return Task.FromResult(AuthenticateResult.NoResult());
            var principal = new ClaimsPrincipal(new ClaimsIdentity([new Claim("TwitchId", "123")], "Tests"));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(principal, "Tests")));
        }
    }

    private sealed class OverlayBus : ITransportBus
    {
        public bool Found { get; init; } = true;
        public string? SettingsError { get; init; }
        public List<object> Requests { get; } = [];
        public List<object> Published { get; } = [];

        public Task PublishAsync<T>(T message, CancellationToken cancellationToken = default) where T : class
        {
            Published.Add(message);
            return Task.CompletedTask;
        }

        public Task<TransportResponse<TResponse>> SendRequestAsync<TRequest, TResponse>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TResponse : class
        {
            Requests.Add(request);
            object response = request switch
            {
                GetOverlayRequest => new GetOverlayResponse { Found = Found, StreamerTwitchUserId = "456", IsLive = true },
                GetOverlayTopRequest => new GetOverlayTopResponse { Found = Found, PeriodKey = "all" },
                GetChannelOverlayRequest => new GetChannelOverlayResponse { Exists = true },
                GetChannelOverlayTopRequest => new GetChannelOverlayTopResponse(),
                _ => new OverlaySettingsResponse { Error = SettingsError, Token = Token }
            };
            return Task.FromResult(new TransportResponse<TResponse> { Success = (TResponse)response });
        }

        public Task<EmptyResponse> SendRequestAsync<T>(T request, CancellationToken cancellationToken = default) where T : class => throw new NotSupportedException();
        public Task<TransportResponse<TSuccess, TFailure>> SendRequestAsync<TRequest, TSuccess, TFailure>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TSuccess : class where TFailure : class => throw new NotSupportedException();
    }
}
