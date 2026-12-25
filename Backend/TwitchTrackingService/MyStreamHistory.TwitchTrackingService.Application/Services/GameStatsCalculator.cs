using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;

namespace MyStreamHistory.TwitchTrackingService.Application.Services;

/// <summary>
/// Builds game statistics from category segments. The game page and the games catalog both use it,
/// so the numbers they show always agree.
/// </summary>
public static class GameStatsCalculator
{
    public static readonly TimeSpan RecentPeriod = TimeSpan.FromDays(30);

    /// <summary>
    /// A live stream not confirmed for this long is treated as not live: polling confirms live streams every
    /// minute and ends missing ones after a 10-minute grace period.
    /// </summary>
    public static readonly TimeSpan LiveConfirmationTimeout = TimeSpan.FromMinutes(15);

    public static IReadOnlyList<GameStats> Build(
        IEnumerable<GameSegmentRow> segments,
        IEnumerable<GamePlaythroughRow> playthroughs,
        DateTime now)
    {
        var playthroughsByGameAndUser = playthroughs
            .GroupBy(p => (p.TwitchCategoryId, p.TwitchUserId))
            .ToDictionary(g => g.Key, g => g.ToList());
        var recentFrom = now - RecentPeriod;

        return segments
            .GroupBy(s => s.TwitchCategoryId)
            .Select(game => BuildGame(game.ToList(), playthroughsByGameAndUser, now, recentFrom))
            .ToList();
    }

    public static GameStats WithoutStreams(GameCategoryRow game) => new(
        new GameSummary(
            game.TwitchCategoryId, game.TwitchId, game.Name, game.BoxArtUrl, game.IgdbId,
            TotalHours: 0, HoursLast30Days: 0, StreamsCount: 0, ChannelsCount: 0, Languages: [],
            LiveCount: 0, CompletedCount: 0, FirstStreamedAt: null, LastStreamedAt: null),
        []);

    /// <summary>Streams the segments belong to, newest first, with the time spent on the segments' game.</summary>
    public static IReadOnlyList<GameStreamStats> BuildStreams(IEnumerable<GameSegmentRow> segments, DateTime now) =>
        segments
            .GroupBy(s => s.StreamSessionId)
            .Select(stream => new GameStreamStats(
                stream.Key,
                stream.First().SessionStartedAt,
                stream.First().SessionEndedAt,
                stream.Any(s => IsOpenOnLiveStream(s, now)),
                stream.Sum(s => Duration(s, now, DateTime.MinValue))))
            .OrderByDescending(s => s.StartedAt)
            .ToList();

    /// <summary>
    /// Playthroughs with streams, in the order they were started. Numbers match the profile shelf
    /// (GetStreamerStatisticsQueryHandler.NumberRuns in Gateway), so a planned playthrough also takes one.
    /// </summary>
    public static IReadOnlyList<PlaythroughHistory> BuildPlaythroughs(IEnumerable<PlaythroughRow> playthroughs, DateTime now) =>
        playthroughs
            .OrderBy(p => p.Segments.Count > 0 ? p.Segments.Min(s => s.StartedAt) : p.CreatedAt)
            .ThenBy(p => p.CreatedAt)
            .Select((playthrough, index) => (playthrough, number: index + 1))
            .Where(item => item.playthrough.Segments.Count > 0)
            .Select(item =>
            {
                var history = BuildHistory(item.playthrough.Segments, now);
                return new PlaythroughHistory(item.playthrough.Id, item.number, item.playthrough.Status, history.Hours, history.Streams);
            })
            .ToList();

    /// <summary>One streamer's segments with a game as streams with running totals and breaks, oldest first.</summary>
    public static GameHistory BuildHistory(IEnumerable<GameSegmentRow> segments, DateTime now)
    {
        var streams = new List<PlaythroughStreamStats>();
        var totalHours = 0d;
        DateTime? previousEnd = null;
        foreach (var stream in segments
            .GroupBy(s => s.StreamSessionId)
            .OrderBy(group => group.Min(s => s.StartedAt)))
        {
            var startedAt = stream.Min(s => s.StartedAt);
            var hours = stream.Sum(s => Duration(s, now, DateTime.MinValue));
            totalHours += hours;
            streams.Add(new PlaythroughStreamStats(
                stream.Key,
                stream.First().SessionStartedAt,
                stream.Any(s => IsOpenOnLiveStream(s, now)),
                hours,
                totalHours,
                previousEnd == null ? 0 : Math.Max(0, (int)(startedAt - previousEnd.Value).TotalDays),
                stream.Select(s => s.StreamCategoryId).ToList()));
            previousEnd = stream.Max(s => SegmentEnd(s, now) ?? s.StartedAt);
        }

        return new GameHistory(totalHours, streams);
    }

    private static GameStats BuildGame(
        List<GameSegmentRow> segments,
        Dictionary<(Guid, int), List<GamePlaythroughRow>> playthroughsByGameAndUser,
        DateTime now,
        DateTime recentFrom)
    {
        var category = segments[0];
        var streamers = segments
            .GroupBy(s => s.TwitchUserId)
            .Select(user => BuildStreamer(
                user.ToList(),
                playthroughsByGameAndUser.GetValueOrDefault((category.TwitchCategoryId, user.Key)),
                now))
            .OrderByDescending(s => s.IsLiveWithGame)
            .ThenByDescending(s => s.LastStreamedAt)
            .ToList();

        var completedCount = streamers.Count(s =>
            playthroughsByGameAndUser.GetValueOrDefault((category.TwitchCategoryId, s.TwitchUserId))?
                .Any(p => p.Status == PlaythroughStatus.Completed) == true);

        var summary = new GameSummary(
            category.TwitchCategoryId,
            category.CategoryTwitchId,
            category.Name,
            category.BoxArtUrl,
            category.IgdbId,
            TotalHours: segments.Sum(s => Duration(s, now, DateTime.MinValue)),
            HoursLast30Days: segments.Sum(s => Duration(s, now, recentFrom)),
            StreamsCount: segments.Select(s => s.StreamSessionId).Distinct().Count(),
            ChannelsCount: streamers.Count,
            Languages: streamers
                .Where(s => s.Language != null)
                .GroupBy(s => s.Language!)
                .OrderByDescending(g => g.Count())
                .ThenBy(g => g.Key, StringComparer.Ordinal)
                .Select(g => g.Key)
                .ToList(),
            LiveCount: streamers.Count(s => s.IsLiveWithGame),
            CompletedCount: completedCount,
            FirstStreamedAt: streamers.Min(s => s.FirstStreamedAt),
            LastStreamedAt: streamers.Max(s => s.LastStreamedAt));

        return new GameStats(summary, streamers);
    }

    private static GameStreamerStats BuildStreamer(
        List<GameSegmentRow> segments,
        List<GamePlaythroughRow>? playthroughs,
        DateTime now)
    {
        var latest = segments.MaxBy(s => s.SessionStartedAt)!;
        var streams = segments
            .GroupBy(s => s.StreamSessionId)
            .Select(g => g.First())
            .ToList();
        var language = streams
            .Where(s => s.Language != null)
            .GroupBy(s => s.Language!)
            .OrderByDescending(g => g.Count())
            .ThenByDescending(g => g.Max(s => s.SessionStartedAt))
            .Select(g => g.Key)
            .FirstOrDefault();
        var playthrough = playthroughs?.MaxBy(p => p.UpdatedAt);

        return new GameStreamerStats(
            latest.TwitchUserId,
            latest.StreamerLogin,
            latest.StreamerDisplayName,
            latest.StreamerAvatarUrl,
            language,
            Hours: segments.Sum(s => Duration(s, now, DateTime.MinValue)),
            StreamsCount: streams.Count,
            FirstStreamedAt: segments.Min(s => s.StartedAt),
            LastStreamedAt: segments.Max(s => s.StartedAt),
            IsLiveWithGame: segments.Any(s => IsOpenOnLiveStream(s, now)),
            Playthrough: playthrough == null
                ? null
                : new GamePlaythroughSummary(playthrough.Status, playthrough.Title, playthrough.StreamsCount));
    }

    /// <summary>Hours of the segment inside [<paramref name="from"/>, <paramref name="now"/>].</summary>
    private static double Duration(GameSegmentRow segment, DateTime now, DateTime from)
    {
        var end = SegmentEnd(segment, now);
        if (end == null)
        {
            return 0;
        }

        var start = segment.StartedAt > from ? segment.StartedAt : from;
        var finish = end.Value < now ? end.Value : now;
        return finish > start ? (finish - start).TotalHours : 0;
    }

    /// <summary>
    /// A closed segment ends at its own end. An open segment of a live stream runs until the stream was last
    /// confirmed live (or now, before the first confirmation), so a stream stuck as live does not keep
    /// growing. An open segment of an ended stream ends with the stream.
    /// </summary>
    private static DateTime? SegmentEnd(GameSegmentRow segment, DateTime now) =>
        segment.EndedAt
        ?? (segment.SessionIsLive ? segment.SessionLastConfirmedLiveAt ?? now : segment.SessionEndedAt);

    private static bool IsOpenOnLiveStream(GameSegmentRow segment, DateTime now) =>
        segment.SessionIsLive
        && segment.EndedAt == null
        && (segment.SessionLastConfirmedLiveAt == null || now - segment.SessionLastConfirmedLiveAt <= LiveConfirmationTimeout);
}
