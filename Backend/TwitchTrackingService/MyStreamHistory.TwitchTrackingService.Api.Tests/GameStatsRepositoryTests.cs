using Microsoft.EntityFrameworkCore;
using MyStreamHistory.TwitchTrackingService.Application.Services;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence;
using MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Repositories;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Api.Tests;

public class GameStatsRepositoryTests
{
    private static readonly DateTime At = new(2026, 11, 20, 18, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task GamePageReadsSegmentsLanguageAndPlaythroughs()
    {
        await using var db = CreateDb();
        var game = new TwitchCategory { TwitchId = "1234567", Name = "Silksong", BoxArtUrl = "art", IgdbId = "12345" };
        var other = new TwitchCategory { TwitchId = "999", Name = "Other", BoxArtUrl = "art", IgdbId = "1" };
        var first = Session(1, "ru", At.AddDays(-2));
        var second = Session(1, "ru", At.AddDays(-1));
        var gameOnFirst = new StreamCategory { StreamSession = first, TwitchCategory = game, StartedAt = first.StartedAt, EndedAt = first.StartedAt.AddHours(2) };
        var gameOnSecond = new StreamCategory { StreamSession = second, TwitchCategory = game, StartedAt = second.StartedAt, EndedAt = second.StartedAt.AddHours(1) };
        var otherOnSecond = new StreamCategory { StreamSession = second, TwitchCategory = other, StartedAt = second.StartedAt.AddHours(1), EndedAt = second.StartedAt.AddHours(3) };
        db.StreamCategories.AddRange(gameOnFirst, gameOnSecond, otherOnSecond);
        db.Playthroughs.Add(new Playthrough
        {
            TwitchUserId = 1,
            TwitchCategory = game,
            Title = "Silksong",
            Status = PlaythroughStatus.Completed,
            PlaythroughStreamCategories =
            [
                new() { StreamCategory = gameOnFirst },
                new() { StreamCategory = gameOnSecond }
            ]
        });
        await db.SaveChangesAsync();

        var stats = await new GameStatsService(new GameStatsRepository(db)).GetGameAsync("1234567");

        Assert.NotNull(stats);
        Assert.Equal(3, stats.Summary.TotalHours, 3);
        Assert.Equal(1, stats.Summary.CompletedCount);
        var streamer = Assert.Single(stats.Streamers);
        Assert.Equal("ru", streamer.Language);
        Assert.Equal(2, streamer.StreamsCount);
        Assert.Equal(2, streamer.Playthrough!.StreamsCount);

        var page = await new GameStatsService(new GameStatsRepository(db)).GetStreamerGameAsync("1234567", 1);
        var playthrough = Assert.Single(page!.Playthroughs);
        Assert.Equal(new[] { first.Id, second.Id }, playthrough.Streams.Select(s => s.StreamSessionId));
        Assert.Equal(3, playthrough.Hours, 3);
        Assert.Null(page.History);
        var audience = Assert.Single(Consumers.GameContractMapper.ToAudienceQueries(page));
        Assert.Equal(playthrough.Id, audience.PlaythroughId);
        Assert.Equal(
            new[] { (gameOnFirst.Id, first.Id), (gameOnSecond.Id, second.Id) },
            audience.Segments.Select(s => (s.SegmentId, s.StreamId)));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GameWithoutStartedPlaythroughsShowsEveryOwnStream(bool planned)
    {
        await using var db = CreateDb();
        var game = new TwitchCategory { TwitchId = "1", Name = "Game", BoxArtUrl = "", IgdbId = "1" };
        StreamCategory Add(int user, DateTime at)
        {
            var segment = new StreamCategory { StreamSession = Session(user, "ru", at), TwitchCategory = game, StartedAt = at, EndedAt = at.AddHours(1) };
            db.StreamCategories.Add(segment);
            return segment;
        }
        var (second, first) = (Add(1, At.AddDays(9)), Add(1, At));
        Add(2, At);
        if (planned) db.Playthroughs.Add(new Playthrough { TwitchUserId = 1, TwitchCategory = game, Title = "Game", Status = PlaythroughStatus.Planned });
        await db.SaveChangesAsync();

        var stats = await new GameStatsService(new GameStatsRepository(db)).GetStreamerGameAsync("1", 1);

        var history = Consumers.GameContractMapper.ToStreamerGame(stats)!.History!;
        Assert.Equal((120, 2), (history.Minutes, history.Streams.Count));
        Assert.Equal(new[] { 0, 8 }, history.Streams.Select(s => s.DaysSincePrevious));
        var audience = Assert.Single(Consumers.GameContractMapper.ToAudienceQueries(stats));
        Assert.Equal(Guid.Empty, audience.PlaythroughId);
        Assert.Equal(new[] { first.Id, second.Id }, audience.Segments.Select(s => s.SegmentId));
    }

    [Fact]
    public async Task SegmentsOutsidePlaythroughsGetTheirOwnHistory()
    {
        await using var db = CreateDb();
        var game = new TwitchCategory { TwitchId = "1", Name = "Game", BoxArtUrl = "", IgdbId = "1" };
        var shared = Session(1, "ru", At);
        StreamCategory Segment(StreamSession session, DateTime at) =>
            new() { StreamSession = session, TwitchCategory = game, StartedAt = at, EndedAt = at.AddHours(1) };
        var played = Segment(shared, At);
        var sameStream = Segment(shared, At.AddHours(2));
        var later = Segment(Session(1, "ru", At.AddDays(3)), At.AddDays(3));
        db.StreamCategories.AddRange(played, sameStream, later);
        db.Playthroughs.Add(new Playthrough
        {
            TwitchUserId = 1,
            TwitchCategory = game,
            Title = "Game",
            Status = PlaythroughStatus.Playing,
            PlaythroughStreamCategories = [new() { StreamCategory = played }]
        });
        await db.SaveChangesAsync();

        var stats = await new GameStatsService(new GameStatsRepository(db)).GetStreamerGameAsync("1", 1);

        var page = Consumers.GameContractMapper.ToStreamerGame(stats)!;
        // A stream that is only partly in the playthrough is in both, each time with its own minutes.
        Assert.Equal(60, Assert.Single(page.Playthroughs).Minutes);
        Assert.Equal(120, page.History!.Minutes);
        Assert.Equal(new[] { shared.Id, later.StreamSessionId }, page.History.Streams.Select(s => s.Id));
        Assert.Equal(
            new[] { $"{page.Playthroughs[0].Id}: {played.Id}", $"{Guid.Empty}: {sameStream.Id}, {later.Id}" },
            Consumers.GameContractMapper.ToAudienceQueries(stats)
                .Select(q => $"{q.PlaythroughId}: {string.Join(", ", q.Segments.Select(s => s.SegmentId))}"));
    }

    [Fact]
    public async Task PlaythroughsOfOtherChannelsAndGamesAreNotMixedIn()
    {
        await using var db = CreateDb();
        var game = new TwitchCategory { TwitchId = "1", Name = "Game", BoxArtUrl = "", IgdbId = "1" };
        var other = new TwitchCategory { TwitchId = "2", Name = "Other", BoxArtUrl = "", IgdbId = "2" };
        foreach (var (user, category) in new[] { (1, game), (1, other), (2, game) })
        {
            var session = Session(user, "ru", At);
            var segment = new StreamCategory { StreamSession = session, TwitchCategory = category, StartedAt = At, EndedAt = At.AddHours(1) };
            db.Playthroughs.Add(new Playthrough
            {
                TwitchUserId = user,
                TwitchCategory = category,
                Title = category.Name,
                Status = PlaythroughStatus.Playing,
                PlaythroughStreamCategories = [new() { StreamCategory = segment }]
            });
        }
        await db.SaveChangesAsync();

        var playthrough = Assert.Single(await new GameStatsRepository(db).GetStreamerPlaythroughsAsync("1", 1));

        var row = Assert.Single(playthrough.Segments);
        Assert.Equal((1, "1"), (row.TwitchUserId, row.CategoryTwitchId));
        Assert.Empty(await new GameStatsRepository(db).GetStreamerPlaythroughsAsync("2", 2));
    }

    [Fact]
    public async Task CatalogReadsOnlyGames()
    {
        await using var db = CreateDb();
        var session = Session(1, "en", At);
        db.StreamCategories.AddRange(
            new StreamCategory
            {
                StreamSession = session,
                TwitchCategory = new TwitchCategory { TwitchId = "1", Name = "Game", BoxArtUrl = "", IgdbId = "7" },
                StartedAt = At,
                EndedAt = At.AddHours(1)
            },
            new StreamCategory
            {
                StreamSession = session,
                TwitchCategory = new TwitchCategory { TwitchId = "509658", Name = "Just Chatting", BoxArtUrl = "" },
                StartedAt = At.AddHours(1),
                EndedAt = At.AddHours(2)
            });
        await db.SaveChangesAsync();

        var catalog = await new GameStatsService(new GameStatsRepository(db)).GetCatalogAsync();

        Assert.Equal(new[] { "Game" }, catalog.Select(g => g.Name));
    }

    [Fact]
    public async Task AddedGameWithoutStreamsHasAPageAndStaysLastInTheCatalog()
    {
        await using var db = CreateDb();
        var session = Session(1, "en", At);
        db.StreamCategories.Add(new StreamCategory
        {
            StreamSession = session,
            TwitchCategory = new TwitchCategory { TwitchId = "1", Name = "Streamed", BoxArtUrl = "", IgdbId = "7" },
            StartedAt = At,
            EndedAt = At.AddHours(1)
        });
        db.TwitchCategories.AddRange(
            new TwitchCategory { TwitchId = "2", Name = "Added", BoxArtUrl = "art", IgdbId = "8" },
            new TwitchCategory { TwitchId = "3", Name = "Music", BoxArtUrl = "" });
        await db.SaveChangesAsync();
        var service = new GameStatsService(new GameStatsRepository(db));

        var added = await service.GetGameAsync("2");
        Assert.Equal("Added", added!.Summary.Name);
        Assert.Empty(added.Streamers);
        Assert.Null(added.Summary.LastStreamedAt);
        Assert.Null(await service.GetGameAsync("3"));
        Assert.Null(await service.GetStreamerGameAsync("2", 1));

        var catalog = await service.GetCatalogAsync();
        foreach (var sort in Enum.GetValues<MyStreamHistory.Shared.Base.Contracts.Games.GamesCatalogSort>())
        {
            var page = Consumers.GetGamesCatalogConsumer.ReadPage(catalog, new() { Sort = sort });
            Assert.Equal(new[] { "Streamed", "Added" }, page.Items.Select(g => g.Name));
        }
        Assert.Empty(Consumers.GetGameSitemapConsumer.Build(catalog).Games);
    }

    private static TwitchTrackingDbContext CreateDb() => new(new DbContextOptionsBuilder<TwitchTrackingDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static StreamSession Session(int twitchUserId, string language, DateTime startedAt) => new()
    {
        TwitchUserId = twitchUserId,
        StreamerLogin = $"streamer{twitchUserId}",
        StreamerDisplayName = $"Streamer{twitchUserId}",
        StartedAt = startedAt,
        EndedAt = startedAt.AddHours(3),
        Language = language
    };
}
