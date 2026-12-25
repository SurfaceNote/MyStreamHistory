using Microsoft.EntityFrameworkCore;
using MyStreamHistory.Shared.Base.Contracts.Viewers;
using MyStreamHistory.ViewerService.Api.Consumers;
using MyStreamHistory.ViewerService.Domain.Entities;
using MyStreamHistory.ViewerService.Infrastructure.Persistence;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class PlaythroughAudienceTests
{
    private static readonly Guid Opening = Guid.NewGuid();
    private static readonly Guid Return = Guid.NewGuid();
    private static readonly Guid Finale = Guid.NewGuid();
    private static readonly Guid FirstStream = Guid.NewGuid();
    private static readonly Guid LastStream = Guid.NewGuid();

    [Fact]
    public async Task AudienceSumsSegmentsAndLeavesOutTheBroadcasterAndBots()
    {
        await using var db = CreateDb();
        db.RankingExcludedAccounts.Add(new RankingExcludedAccount { Login = "nightbot", AddedBy = "test" });
        Watch(db, "7", "streamer", (Opening, 60), (Finale, 60));
        Watch(db, "1", "NightBot", (Opening, 60), (Finale, 60));
        Watch(db, "2", "loyal", (Opening, 20), (Return, 25), (Finale, 30));
        Watch(db, "3", "guest", (Opening, 50));
        Watch(db, "4", "other_game", (Guid.NewGuid(), 500));
        await db.SaveChangesAsync();

        var audience = await Load(db);

        Assert.Equal(2, audience.RecordedStreamsCount);
        Assert.Equal(2, audience.ViewersCount);
        Assert.Equal(
            new[] { ("loyal", 75, 2), ("guest", 50, 1) },
            audience.Viewers.Select(v => (v.DisplayName, v.Minutes, v.StreamsCount)));
        Assert.NotNull(audience.Viewers[0].Level);
        Assert.Null(audience.Viewers[1].Level);
    }

    [Fact]
    public async Task StreamsBeforeChatWasCollectedAreNotCounted()
    {
        await using var db = CreateDb();
        // Only the streamer was in chat: nobody to show, but the stream was recorded.
        Watch(db, "7", "streamer", (Finale, 60));
        await db.SaveChangesAsync();

        var audience = await Load(db);

        Assert.Equal(1, audience.RecordedStreamsCount);
        Assert.Equal(0, audience.ViewersCount);
        Assert.Empty(audience.Viewers);
    }

    [Fact]
    public async Task ViewersComeInPagesWithTheFullCount()
    {
        await using var db = CreateDb();
        for (var i = 1; i <= 30; i++) Watch(db, (100 + i).ToString(), "viewer" + i, (Finale, i));
        await db.SaveChangesAsync();

        var first = await Load(db);
        var rest = await Load(db, offset: 10, limit: 1000);
        var beyond = await Load(db, offset: 30);

        Assert.Equal((30, 30, 30), (first.ViewersCount, rest.ViewersCount, beyond.ViewersCount));
        Assert.Equal(
            Enumerable.Range(1, 30).Reverse().Select(i => "viewer" + i),
            first.Viewers.Concat(rest.Viewers).Select(v => v.DisplayName));
        Assert.Equal(10, first.Viewers.Count);
        Assert.Empty(beyond.Viewers);
    }

    private static PlaythroughAudienceQuery Query() => new()
    {
        PlaythroughId = Guid.NewGuid(),
        Segments =
        [
            new() { SegmentId = Opening, StreamId = FirstStream },
            new() { SegmentId = Return, StreamId = FirstStream },
            new() { SegmentId = Finale, StreamId = LastStream }
        ]
    };

    private static async Task<PlaythroughAudienceDto> Load(ViewerServiceDbContext db, int offset = 0, int limit = 10)
    {
        var query = Query();
        var response = await new GetPlaythroughAudienceConsumer(db, new RankingExclusionRepository(db))
            .LoadAsync(new GetPlaythroughAudienceRequest { StreamerTwitchUserId = "7", Playthroughs = [query], Offset = offset, Limit = limit });
        var result = Assert.Single(response.Playthroughs);
        Assert.Equal(query.PlaythroughId, result.PlaythroughId);
        return result.Audience;
    }

    private static void Watch(ViewerServiceDbContext db, string twitchId, string login, params (Guid Segment, int Minutes)[] segments)
    {
        var viewer = new Viewer { Id = Guid.NewGuid(), TwitchUserId = twitchId, Login = login.ToLowerInvariant(), DisplayName = login };
        db.Viewers.Add(viewer);
        foreach (var (segment, minutes) in segments)
            db.ViewerCategoryWatches.Add(new ViewerCategoryWatch { Id = Guid.NewGuid(), ViewerId = viewer.Id, StreamCategoryId = segment, MinutesWatched = minutes });
        if (login == "loyal")
            db.ViewerStats.Add(new ViewerStats { Id = Guid.NewGuid(), ViewerId = viewer.Id, StreamerTwitchUserId = "7", Experience = 100 });
    }

    private static ViewerServiceDbContext CreateDb() => new(new DbContextOptionsBuilder<ViewerServiceDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
}
