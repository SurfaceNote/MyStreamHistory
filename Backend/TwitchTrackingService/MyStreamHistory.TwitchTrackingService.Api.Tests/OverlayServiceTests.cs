using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Application.Transport;
using MyStreamHistory.Shared.Base.Contracts.Community;
using MyStreamHistory.Shared.Base.Contracts.Overlay;
using MyStreamHistory.ViewerService.Domain.Entities;
using MyStreamHistory.ViewerService.Infrastructure.Persistence;
using MyStreamHistory.ViewerService.Infrastructure.Services;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class OverlayServiceTests
{
    private const string Channel = "123";
    private static readonly DateTimeOffset Now = new(2026, 12, 24, 18, 0, 0, TimeSpan.Zero);

    private readonly string _database = Guid.NewGuid().ToString();
    private readonly SessionsBus _bus = new();
    private readonly FixedTime _time = new(Now);

    [Fact]
    public async Task FirstVisit_CreatesDefaultsInTheOwnersLanguage_AndKeepsTheTokenAfterwards()
    {
        var created = await Service().GetSettingsAsync(Channel, "ru");
        var again = await Service().GetSettingsAsync(Channel, "de");

        Assert.Matches("^[A-Za-z0-9_-]{32}$", created.Token);
        Assert.Equal("ru", created.Settings.Language);
        Assert.Equal([10, 20, 30], new[] { created.Settings.Stream, created.Settings.Month, created.Settings.All }.Select(t => t.IntervalMinutes));
        Assert.Equal(created.Token, again.Token);
        Assert.Equal("ru", again.Settings.Language);
        Assert.True(new OverlaySettingsDto().IsValid());
    }

    [Fact]
    public async Task SavedSettings_ReachTheOverlay_WithoutChangingTheLink()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        var saved = await Service().UpdateSettingsAsync(Channel, new()
        {
            Month = new() { Enabled = false, IntervalMinutes = 60 }, Stream = new() { IntervalMinutes = 1 },
            Style = "compact", Rows = 5, Accent = "#FF00aa"
        });
        var overlay = await Service().GetByTokenAsync(token);

        Assert.Null(saved.Error);
        Assert.Equal(token, saved.Token);
        Assert.True(overlay.Found);
        Assert.Equal(Channel, overlay.StreamerTwitchUserId);
        Assert.False(overlay.Settings.Month.Enabled);
        Assert.Equal(1, overlay.Settings.Stream.IntervalMinutes);
        Assert.Equal("compact", overlay.Settings.Style);
    }

    [Fact]
    public async Task InvalidSettings_AreRejectedAndNothingChanges()
    {
        await Service().GetSettingsAsync(Channel, "en");
        OverlaySettingsDto[] invalid =
        [
            new() { Stream = new() { IntervalMinutes = 0 } }, new() { All = new() { IntervalMinutes = 61 } }, new() { Month = null! },
            new() { DurationSeconds = 9 }, new() { DurationSeconds = 31 }, new() { Rows = 7 }, new() { Style = "neon" }, new() { Size = "huge" },
            new() { Accent = "red;background:url(x)" }, new() { Accent = "#a3baff\n" }, new() { Accent = null! }, new() { Language = "xx" }
        ];
        foreach (var settings in invalid)
            Assert.Equal("invalidOverlaySettings", (await Service().UpdateSettingsAsync(Channel, settings)).Error);
        Assert.Equal(10, (await Service().GetSettingsAsync(Channel, "en")).Settings.Rows);
    }

    [Fact]
    public async Task NewToken_DisablesTheOldLinkAndKeepsTheSettings()
    {
        var old = (await Service().UpdateSettingsAsync(Channel, new() { Rows = 3 })).Token;
        var rotated = await Service().RotateTokenAsync(Channel);

        Assert.NotEqual(old, rotated.Token);
        Assert.Equal(3, rotated.Settings.Rows);
        Assert.False((await Service().GetByTokenAsync(old)).Found);
        Assert.False((await Service().GetTopAsync(old, OverlayPeriods.All)).Found);
        Assert.True((await Service().GetByTokenAsync(rotated.Token)).Found);
    }

    [Fact]
    public async Task IsLive_FollowsTheStreamSession()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        Session(daysAgo: 2);
        Assert.False((await Service().GetByTokenAsync(token)).IsLive);
        Session(daysAgo: 0, live: true);
        Assert.True((await Service().GetByTokenAsync(token)).IsLive);
    }

    [Fact]
    public async Task StreamTop_SumsEveryCategoryOfTheLiveStreamOnly_WithoutBotsAndTheBroadcaster()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        var past = Session(daysAgo: 1);
        var live = Session(daysAgo: 0, live: true, categories: 2);
        await using (var db = Db())
        {
            db.RankingExcludedAccounts.Add(new() { Login = "nightbot", AddedBy = "default" });
            Watch(db, "1", "anna", past.CategoryIds[0], 100);
            Watch(db, "1", "anna", live.CategoryIds[0], 3);
            Watch(db, "1", "anna", live.CategoryIds[1], 4);
            Watch(db, "2", "boris", live.CategoryIds[0], 5);
            Watch(db, "3", "NightBot", live.CategoryIds[0], 50);
            Watch(db, Channel, "streamer", live.CategoryIds[0], 50);
            await db.SaveChangesAsync();
        }

        var top = await Service().GetTopAsync(token, OverlayPeriods.Stream);

        Assert.Equal([("anna", 7m), ("boris", 5m)], top.Viewers.Select(v => (v.DisplayName, v.Experience)));
        Assert.Equal(live.Id.ToString(), top.PeriodKey);
    }

    [Fact]
    public async Task StreamTop_IsEmptyWhileOffline()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        Session(daysAgo: 1);
        var top = await Service().GetTopAsync(token, OverlayPeriods.Stream);
        Assert.True(top.Found);
        Assert.Empty(top.Viewers);
    }

    [Fact]
    public async Task MonthTop_UsesTheChannelTimeZone_AndTheMonthTheStreamBeganIn()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        // 30 November 22:30 UTC is already 1 December in Prague.
        var firstOfMonth = Session(new DateTime(2026, 11, 30, 23, 30, 0, DateTimeKind.Utc));
        var november = Session(new DateTime(2026, 11, 30, 22, 30, 0, DateTimeKind.Utc));
        await using (var db = Db())
        {
            db.CommunitySettings.Add(new() { StreamerTwitchUserId = Channel, TimeZoneId = "Europe/Prague" });
            Watch(db, "1", "anna", firstOfMonth.CategoryIds[0], 10);
            Watch(db, "2", "boris", november.CategoryIds[0], 90);
            await db.SaveChangesAsync();
        }

        var top = await Service().GetTopAsync(token, OverlayPeriods.Month);
        Assert.Equal("2026-12", top.PeriodKey);
        Assert.Equal(["anna"], top.Viewers.Select(v => v.DisplayName));

        // A New Year's Eve stream is still a December stream after midnight.
        Session(new DateTime(2026, 12, 31, 20, 0, 0, DateTimeKind.Utc), live: true);
        _time.Value = new(2027, 1, 1, 1, 0, 0, TimeSpan.Zero);
        Assert.Equal("2026-12", (await Service().GetTopAsync(token, OverlayPeriods.Month)).PeriodKey);
    }

    [Fact]
    public async Task AdminView_ShowsTheOwnersSettings_WithoutCreatingAnOverlay()
    {
        Assert.False((await Service().GetChannelOverlayAsync(Channel)).Exists);
        await using (var db = Db()) Assert.Empty(db.OverlaySettings);

        await Service().UpdateSettingsAsync(Channel, new() { Rows = 5 });
        var overlay = await Service().GetChannelOverlayAsync(Channel);
        Assert.True(overlay.Exists);
        Assert.Equal(5, overlay.Settings.Rows);
        Assert.False(overlay.IsLive);
    }

    [Fact]
    public async Task AdminView_FollowsALiveStreamExactlyLikeTheOwnersLink()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        var live = Session(daysAgo: 0, live: true);
        await using (var db = Db())
        {
            Watch(db, "1", "anna", live.CategoryIds[0], 10);
            await db.SaveChangesAsync();
        }

        Assert.True((await Service().GetChannelOverlayAsync(Channel)).IsLive);
        foreach (var period in new[] { OverlayPeriods.Stream, OverlayPeriods.Month, OverlayPeriods.All })
        {
            var owner = await Service().GetTopAsync(token, period);
            var admin = await Service().GetChannelTopAsync(Channel, period);
            Assert.NotEmpty(admin.PeriodKey);
            Assert.Equal(owner.PeriodKey, admin.PeriodKey);
            Assert.Equal(owner.Viewers.Select(v => (v.TwitchUserId, v.Experience)), admin.Viewers.Select(v => (v.TwitchUserId, v.Experience)));
        }
    }

    [Fact]
    public async Task AdminView_ShowsEveryTopWhileOffline_TakingTheLatestStream()
    {
        Assert.Null((await Service().GetChannelTopAsync(Channel, OverlayPeriods.Stream)).StreamStartedAt);
        var older = Session(daysAgo: 200);
        var latest = Session(daysAgo: 100);
        var thisMonth = Session(daysAgo: 3);
        _bus.Sessions!.Remove(thisMonth);
        await using (var db = Db())
        {
            Watch(db, "1", "anna", older.CategoryIds[0], 50);
            Watch(db, "2", "boris", latest.CategoryIds[0], 5);
            Watch(db, "3", "clara", thisMonth.CategoryIds[0], 7);
            await db.SaveChangesAsync();
        }

        var stream = await Service().GetChannelTopAsync(Channel, OverlayPeriods.Stream);
        Assert.Equal(["boris"], stream.Viewers.Select(v => v.DisplayName));
        Assert.Equal(latest.StartedAt, stream.StreamStartedAt);
        Assert.False(stream.IsLive);

        _bus.Sessions.Add(thisMonth);
        Assert.Equal(["clara"], (await Service().GetChannelTopAsync(Channel, OverlayPeriods.Month)).Viewers.Select(v => v.DisplayName));
        // A live stream wins over anything else.
        latest.IsLive = true;
        stream = await Service().GetChannelTopAsync(Channel, OverlayPeriods.Stream);
        Assert.Equal((true, latest.StartedAt), (stream.IsLive, stream.StreamStartedAt));
    }

    [Fact]
    public async Task UnavailableSessions_AreAnError_NotAnOfflineChannel()
    {
        var token = (await Service().GetSettingsAsync(Channel, "en")).Token;
        _bus.Sessions = null;
        await Assert.ThrowsAsync<InvalidOperationException>(() => Service().GetByTokenAsync(token));
    }

    private ViewerServiceDbContext Db() => new(new DbContextOptionsBuilder<ViewerServiceDbContext>().UseInMemoryDatabase(_database).Options);

    private OverlayService Service()
    {
        var db = Db();
        return new(db, new ViewerStatsRepository(db), _bus, _time);
    }

    private CommunitySession Session(int daysAgo, bool live = false, int categories = 1) =>
        Session(Now.UtcDateTime.AddDays(-daysAgo).AddHours(-1), live, categories);

    private CommunitySession Session(DateTime startedAt, bool live = false, int categories = 1)
    {
        var session = new CommunitySession
        {
            Id = Guid.NewGuid(), StartedAt = startedAt, IsLive = live,
            CategoryIds = Enumerable.Range(0, categories).Select(_ => Guid.NewGuid()).ToList()
        };
        _bus.Sessions!.Add(session);
        return session;
    }

    private static void Watch(ViewerServiceDbContext db, string twitchUserId, string login, Guid category, decimal experience)
    {
        var viewer = db.Viewers.Local.FirstOrDefault(v => v.TwitchUserId == twitchUserId)
            ?? db.Add(new Viewer { Id = Guid.NewGuid(), TwitchUserId = twitchUserId, Login = login, DisplayName = login }).Entity;
        db.Add(new ViewerCategoryWatch { Id = Guid.NewGuid(), Viewer = viewer, ViewerId = viewer.Id, StreamCategoryId = category, Experience = experience });
    }

    private sealed class FixedTime(DateTimeOffset value) : TimeProvider
    {
        public DateTimeOffset Value { get; set; } = value;
        public override DateTimeOffset GetUtcNow() => Value;
    }

    private sealed class SessionsBus : ITransportBus
    {
        public List<CommunitySession>? Sessions { get; set; } = [];

        public Task<TransportResponse<TResponse>> SendRequestAsync<TRequest, TResponse>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TResponse : class
        {
            var since = Assert.IsType<GetCommunitySessionsRequest>(request).StartedSince;
            var response = Sessions == null ? null
                : new GetCommunitySessionsResponse { Sessions = Sessions.Where(s => since == null || s.StartedAt >= since || s.IsLive).ToList() };
            return Task.FromResult(new TransportResponse<TResponse> { Success = response as TResponse });
        }

        public Task PublishAsync<T>(T message, CancellationToken cancellationToken = default) where T : class => throw new NotSupportedException();
        public Task<EmptyResponse> SendRequestAsync<TRequest>(TRequest request, CancellationToken cancellationToken = default) where TRequest : class => throw new NotSupportedException();
        public Task<TransportResponse<TSuccess, TFailure>> SendRequestAsync<TRequest, TSuccess, TFailure>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : class where TSuccess : class where TFailure : class => throw new NotSupportedException();
    }
}
