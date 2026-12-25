using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;
using MyStreamHistory.TwitchTrackingService.Application.Services;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;
using Xunit;

namespace MyStreamHistory.TwitchTrackingService.Application.Tests.Services;

public class GameStatsCalculatorTests
{
    private static readonly DateTime Now = new(2026, 11, 23, 20, 0, 0, DateTimeKind.Utc);
    private static readonly Guid Silksong = Guid.NewGuid();
    private static readonly Guid JustChatting = Guid.NewGuid();

    [Fact]
    public void LeavingAndReturningToAGameInOneStreamCountsOneStreamAndSumsHours()
    {
        var stream = Guid.NewGuid();
        var game = Single(Build(
            Segment(1, stream, Now.AddDays(-2), hours: 1),
            Segment(1, stream, Now.AddDays(-2).AddHours(2), hours: 1.5)));

        Assert.Equal(2.5, game.Summary.TotalHours, 3);
        Assert.Equal(1, game.Summary.StreamsCount);
        var streamer = Assert.Single(game.Streamers);
        Assert.Equal(1, streamer.StreamsCount);
        Assert.Equal(2.5, streamer.Hours, 3);
    }

    [Fact]
    public void StreamsOfAGameGoNewestFirstWithTheTimeSpentOnIt()
    {
        var older = Guid.NewGuid();
        var live = Guid.NewGuid();
        var streams = GameStatsCalculator.BuildStreams(
        [
            Segment(1, older, Now.AddDays(-2), hours: 1),
            Segment(1, older, Now.AddDays(-2).AddHours(2), hours: 1.5),
            Segment(1, live, Now.AddHours(-1), hours: null, sessionLive: true)
        ], Now);

        Assert.Equal(new[] { live, older }, streams.Select(s => s.StreamSessionId));
        Assert.True(streams[0].IsLiveWithGame);
        Assert.Equal(1, streams[0].Hours, 3);
        Assert.False(streams[1].IsLiveWithGame);
        Assert.Equal(2.5, streams[1].Hours, 3);
    }

    [Fact]
    public void PlaythroughGoesOldestFirstWithRunningTotalsAndBreaks()
    {
        var (first, second) = (Guid.NewGuid(), Guid.NewGuid());
        var start = Now.AddDays(-20);
        var history = Assert.Single(GameStatsCalculator.BuildPlaythroughs(
        [
            Run(PlaythroughStatus.Completed, start,
                Segment(1, second, start.AddDays(12), hours: 3),
                Segment(1, first, start, hours: 1),
                // Back to the game later in the same stream: one stream, no break.
                Segment(1, first, start.AddHours(2), hours: 1.5))
        ], Now));

        Assert.Equal(5.5, history.Hours, 3);
        Assert.Equal(new[] { first, second }, history.Streams.Select(s => s.StreamSessionId));
        Assert.Equal(new[] { 2.5, 3 }, history.Streams.Select(s => Math.Round(s.Hours, 3)));
        Assert.Equal(new[] { 2.5, 5.5 }, history.Streams.Select(s => Math.Round(s.TotalHours, 3)));
        // 12 days minus the 3.5 hours the first stream took.
        Assert.Equal(new[] { 0, 11 }, history.Streams.Select(s => s.DaysSincePrevious));
        Assert.Equal(new[] { 2, 1 }, history.Streams.Select(s => s.StreamCategoryIds.Count));
    }

    [Fact]
    public void HistoryOfAGameWithoutPlaythroughsCoversEveryStream()
    {
        var (first, second) = (Guid.NewGuid(), Guid.NewGuid());
        var history = GameStatsCalculator.BuildHistory(
            [Segment(1, second, Now.AddDays(-1), hours: 2), Segment(1, first, Now.AddDays(-10), hours: 1)], Now);

        Assert.Equal(3, history.Hours, 3);
        Assert.Equal(new[] { first, second }, history.Streams.Select(s => s.StreamSessionId));
        Assert.Equal(new[] { 0, 8 }, history.Streams.Select(s => s.DaysSincePrevious));
    }

    [Fact]
    public void PlaythroughsAreNumberedByStartAndOnesWithoutStreamsAreLeftOut()
    {
        var histories = GameStatsCalculator.BuildPlaythroughs(
        [
            Run(PlaythroughStatus.Playing, Now.AddDays(-30), Segment(1, Guid.NewGuid(), Now.AddHours(-2), hours: null, sessionLive: true)),
            Run(PlaythroughStatus.Planned, Now.AddDays(-5)),
            // Added to the site last, but played first.
            Run(PlaythroughStatus.Completed, Now.AddDays(-1), Segment(1, Guid.NewGuid(), Now.AddDays(-60), hours: 1))
        ], Now);

        Assert.Equal(
            new[] { (1, PlaythroughStatus.Completed), (3, PlaythroughStatus.Playing) },
            histories.Select(h => (h.RunNumber, h.Status)));
        var live = Assert.Single(histories[1].Streams);
        Assert.True(live.IsLiveWithGame);
        Assert.Equal(2, live.Hours, 3);
    }

    private static PlaythroughRow Run(PlaythroughStatus status, DateTime createdAt, params GameSegmentRow[] segments) =>
        new(Guid.NewGuid(), status, createdAt, segments);

    [Fact]
    public void SummaryCountsChannelsStreamsAndDates()
    {
        var first = Now.AddDays(-40);
        var last = Now.AddDays(-1);
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), first, hours: 2),
            Segment(1, Guid.NewGuid(), Now.AddDays(-10), hours: 3),
            Segment(2, Guid.NewGuid(), last, hours: 1)));

        Assert.Equal(6, game.Summary.TotalHours, 3);
        Assert.Equal(3, game.Summary.StreamsCount);
        Assert.Equal(2, game.Summary.ChannelsCount);
        Assert.Equal(first, game.Summary.FirstStreamedAt);
        Assert.Equal(last, game.Summary.LastStreamedAt);
    }

    [Fact]
    public void RecentHoursOnlyCountTheLast30Days()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddDays(-45), hours: 4),
            // Starts one hour before the period: only the last hour is recent.
            Segment(1, Guid.NewGuid(), Now.AddDays(-30).AddHours(-1), hours: 2),
            Segment(1, Guid.NewGuid(), Now.AddDays(-3), hours: 3)));

        Assert.Equal(9, game.Summary.TotalHours, 3);
        Assert.Equal(4, game.Summary.HoursLast30Days, 3);
    }

    [Fact]
    public void OpenSegmentOfALiveStreamRunsUntilNowAndMarksTheStreamerLive()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddHours(-1.5), hours: null, sessionLive: true),
            Segment(2, Guid.NewGuid(), Now.AddDays(-1), hours: 2)));

        var live = game.Streamers[0];
        Assert.Equal(1, live.TwitchUserId);
        Assert.True(live.IsLiveWithGame);
        Assert.Equal(1.5, live.Hours, 3);
        Assert.False(game.Streamers[1].IsLiveWithGame);
        Assert.Equal(1, game.Summary.LiveCount);
    }

    [Fact]
    public void OpenSegmentOfAStreamStuckAsLiveEndsAtTheLastLiveConfirmation()
    {
        var start = Now.AddDays(-50);
        var segment = Segment(1, Guid.NewGuid(), start, hours: null, sessionLive: true) with
        {
            SessionLastConfirmedLiveAt = start.AddHours(3)
        };

        var game = Single(Build(segment));

        Assert.Equal(3, game.Summary.TotalHours, 3);
        Assert.Equal(0, game.Summary.HoursLast30Days, 3);
        Assert.False(game.Streamers[0].IsLiveWithGame);
    }

    [Fact]
    public void RecentlyConfirmedLiveStreamIsLive()
    {
        var segment = Segment(1, Guid.NewGuid(), Now.AddHours(-2), hours: null, sessionLive: true) with
        {
            SessionLastConfirmedLiveAt = Now.AddMinutes(-5)
        };

        var streamer = Single(Build(segment)).Streamers[0];

        Assert.True(streamer.IsLiveWithGame);
        Assert.Equal(2 - 5 / 60.0, streamer.Hours, 3);
    }

    [Fact]
    public void LiveStreamThatSwitchedToAnotherGameIsNotLiveWithThisOne()
    {
        var game = Single(Build(Segment(1, Guid.NewGuid(), Now.AddHours(-3), hours: 1, sessionLive: true)));

        Assert.False(game.Streamers[0].IsLiveWithGame);
        Assert.Equal(0, game.Summary.LiveCount);
    }

    [Fact]
    public void OpenSegmentOfAnEndedStreamEndsWithTheStream()
    {
        var start = Now.AddDays(-1);
        var segment = Segment(1, Guid.NewGuid(), start, hours: null) with { SessionEndedAt = start.AddHours(2) };

        Assert.Equal(2, Single(Build(segment)).Summary.TotalHours, 3);
    }

    [Fact]
    public void StreamerLanguageIsTheMostCommonAndTiesGoToTheLatest()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddDays(-5), hours: 1, language: "ru"),
            Segment(1, Guid.NewGuid(), Now.AddDays(-4), hours: 1, language: "ru"),
            Segment(1, Guid.NewGuid(), Now.AddDays(-3), hours: 1, language: "en"),
            Segment(2, Guid.NewGuid(), Now.AddDays(-5), hours: 1, language: "de"),
            Segment(2, Guid.NewGuid(), Now.AddDays(-2), hours: 1, language: "ru"),
            Segment(3, Guid.NewGuid(), Now.AddDays(-2), hours: 1, language: null)));

        var byUser = game.Streamers.ToDictionary(s => s.TwitchUserId);
        Assert.Equal("ru", byUser[1].Language);
        Assert.Equal("ru", byUser[2].Language);
        Assert.Null(byUser[3].Language);
        Assert.Equal(new[] { "ru" }, game.Summary.Languages);
    }

    [Fact]
    public void GameLanguagesAreOrderedByNumberOfStreamers()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddDays(-1), hours: 1, language: "en"),
            Segment(2, Guid.NewGuid(), Now.AddDays(-1), hours: 1, language: "cs"),
            Segment(3, Guid.NewGuid(), Now.AddDays(-1), hours: 1, language: "cs")));

        Assert.Equal(new[] { "cs", "en" }, game.Summary.Languages);
    }

    [Fact]
    public void StreamerShowsTheLatestPlaythroughAndCompletedCountsAnyCompletion()
    {
        var game = Single(GameStatsCalculator.Build(
            [
                Segment(1, Guid.NewGuid(), Now.AddDays(-3), hours: 1),
                Segment(2, Guid.NewGuid(), Now.AddDays(-2), hours: 1),
                Segment(3, Guid.NewGuid(), Now.AddDays(-1), hours: 1)
            ],
            [
                // Streamer 1 finished the game and is now replaying it.
                new GamePlaythroughRow(Silksong, 1, PlaythroughStatus.Completed, "First run", Now.AddDays(-20), 7),
                new GamePlaythroughRow(Silksong, 1, PlaythroughStatus.Playing, "Steel soul", Now.AddDays(-2), 2),
                new GamePlaythroughRow(Silksong, 2, PlaythroughStatus.Dropped, "Silksong", Now.AddDays(-2), 3),
                new GamePlaythroughRow(JustChatting, 3, PlaythroughStatus.Completed, "Other game", Now, 1)
            ],
            Now));

        var byUser = game.Streamers.ToDictionary(s => s.TwitchUserId);
        Assert.Equal(new GamePlaythroughSummary(PlaythroughStatus.Playing, "Steel soul", 2), byUser[1].Playthrough);
        Assert.Equal(PlaythroughStatus.Dropped, byUser[2].Playthrough!.Status);
        Assert.Null(byUser[3].Playthrough);
        Assert.Equal(1, game.Summary.CompletedCount);
    }

    [Fact]
    public void StreamersAreOrderedLiveFirstThenByLastStream()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddDays(-10), hours: 1),
            Segment(2, Guid.NewGuid(), Now.AddDays(-1), hours: 1),
            Segment(3, Guid.NewGuid(), Now.AddDays(-20), hours: null, sessionLive: true) with { StartedAt = Now.AddHours(-1) }));

        Assert.Equal(new[] { 3, 2, 1 }, game.Streamers.Select(s => s.TwitchUserId));
    }

    [Fact]
    public void StreamerNameComesFromTheLatestStream()
    {
        var game = Single(Build(
            Segment(1, Guid.NewGuid(), Now.AddDays(-10), hours: 1) with { StreamerDisplayName = "OldName" },
            Segment(1, Guid.NewGuid(), Now.AddDays(-1), hours: 1) with { StreamerDisplayName = "NewName" }));

        Assert.Equal("NewName", game.Streamers[0].StreamerDisplayName);
    }

    [Fact]
    public async Task CatalogLeavesOutNonGameCategories()
    {
        var repository = Fake<IGameStatsRepository>.Create(new()
        {
            [nameof(IGameStatsRepository.GetSegmentsAsync)] = _ => Task.FromResult<IReadOnlyList<GameSegmentRow>>(
            [
                Segment(1, Guid.NewGuid(), Now.AddDays(-1), hours: 1),
                Segment(1, Guid.NewGuid(), Now.AddDays(-1), hours: 1) with
                {
                    TwitchCategoryId = JustChatting, CategoryTwitchId = "509658", Name = "Just Chatting", IgdbId = null
                }
            ]),
            [nameof(IGameStatsRepository.GetPlaythroughsAsync)] = _ => Task.FromResult<IReadOnlyList<GamePlaythroughRow>>([]),
            [nameof(IGameStatsRepository.GetGamesWithoutStreamsAsync)] = _ => Task.FromResult<IReadOnlyList<GameCategoryRow>>([])
        });

        var catalog = await new GameStatsService(repository).GetCatalogAsync();

        Assert.Equal(new[] { "Hollow Knight: Silksong" }, catalog.Select(g => g.Name));
    }

    [Fact]
    public async Task UnknownGameHasNoStats()
    {
        var repository = Fake<IGameStatsRepository>.Create(new()
        {
            [nameof(IGameStatsRepository.GetSegmentsAsync)] = _ => Task.FromResult<IReadOnlyList<GameSegmentRow>>([]),
            [nameof(IGameStatsRepository.GetGamesWithoutStreamsAsync)] = _ => Task.FromResult<IReadOnlyList<GameCategoryRow>>([])
        });

        Assert.Null(await new GameStatsService(repository).GetGameAsync("404"));
    }

    private static IReadOnlyList<GameStats> Build(params GameSegmentRow[] segments) =>
        GameStatsCalculator.Build(segments, [], Now);

    private static GameStats Single(IReadOnlyList<GameStats> games) => Assert.Single(games);

    /// <summary>A Silksong segment; <paramref name="hours"/> null leaves it open.</summary>
    private static GameSegmentRow Segment(
        int userId,
        Guid streamId,
        DateTime startedAt,
        double? hours,
        bool sessionLive = false,
        string? language = "ru") =>
        new(
            Silksong,
            "1234567",
            "Hollow Knight: Silksong",
            "https://box/art.jpg",
            "12345",
            streamId,
            userId,
            $"streamer{userId}",
            $"Streamer{userId}",
            null,
            language,
            sessionLive,
            null,
            startedAt,
            sessionLive ? null : startedAt.AddHours(hours ?? 0),
            startedAt,
            hours == null ? null : startedAt.AddHours(hours.Value),
            Guid.NewGuid());
}
