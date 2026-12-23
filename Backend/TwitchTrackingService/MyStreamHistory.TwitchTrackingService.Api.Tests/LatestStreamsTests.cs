using Microsoft.EntityFrameworkCore;
using MyStreamHistory.TwitchTrackingService.Api.Consumers;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class LatestStreamsTests
{
    private static readonly DateTime At = new(2026, 12, 20, 18, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task ReturnsOneLatestStreamPerChannelWithItsLastCategory()
    {
        await using var db = new TwitchTrackingDbContext(new DbContextOptionsBuilder<TwitchTrackingDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var latest = Session(1, At, "ru", "Fallback");
        latest.StreamCategories.Add(Category("Just Chatting", At));
        latest.StreamCategories.Add(Category("Black Book", At.AddHours(1)));
        db.StreamSessions.AddRange(
            Session(1, At.AddDays(-3), "en", "Old game"), latest, Session(2, At.AddDays(-1), null, "Hades II"));
        await db.SaveChangesAsync();

        var rows = (await GetLiveStreamersConsumer.LatestStreams(db).ToListAsync()).OrderBy(r => r.TwitchUserId).ToList();

        Assert.Equal(2, rows.Count);
        Assert.Equal((1, At, "Black Book", "ru"), (rows[0].TwitchUserId, rows[0].StartedAt, rows[0].CategoryName, rows[0].Language));
        Assert.Equal((2, At.AddDays(-1), "Hades II", null), (rows[1].TwitchUserId, rows[1].StartedAt, rows[1].CategoryName, rows[1].Language));
    }

    [Fact]
    public void TranslatesToPostgreSql()
    {
        // No connection is opened: the in-memory provider would accept queries PostgreSQL cannot run.
        using var db = new TwitchTrackingDbContext(new DbContextOptionsBuilder<TwitchTrackingDbContext>()
            .UseNpgsql("Host=unused").Options);

        Assert.Contains("StreamSessions", GetLiveStreamersConsumer.LatestStreams(db).ToQueryString());
    }

    private static StreamSession Session(int userId, DateTime startedAt, string? language, string game) => new()
    {
        TwitchUserId = userId, StreamerLogin = $"s{userId}", StreamerDisplayName = $"S{userId}",
        StartedAt = startedAt, EndedAt = startedAt.AddHours(2), Language = language, GameName = game
    };

    private static StreamCategory Category(string name, DateTime startedAt) => new()
    {
        StartedAt = startedAt,
        TwitchCategory = new TwitchCategory { TwitchId = name, Name = name, BoxArtUrl = "" }
    };
}
