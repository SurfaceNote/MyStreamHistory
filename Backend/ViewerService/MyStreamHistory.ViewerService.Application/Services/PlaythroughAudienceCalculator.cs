using MyStreamHistory.Shared.Base.Contracts.Viewers;

namespace MyStreamHistory.ViewerService.Application.Services;

/// <summary>Time a chat account spent on one category segment of a stream.</summary>
public sealed record SegmentWatch(Guid ViewerId, Guid StreamCategoryId, int Minutes);

public sealed record PlaythroughViewer(Guid ViewerId, int Minutes, int StreamsCount);

public sealed record PlaythroughAudience(
    int RecordedStreamsCount,
    int ViewersCount,
    IReadOnlyList<PlaythroughViewer> Viewers);

/// <summary>Who went through a game together with the streamer. Pure, so it is unit tested.</summary>
public static class PlaythroughAudienceCalculator
{
    public const int MaxPageSize = 100;

    /// <param name="excluded">The broadcaster and bots: they do not count as audience, but prove that chat was recorded.</param>
    public static PlaythroughAudience Build(
        PlaythroughAudienceQuery playthrough,
        IReadOnlyCollection<SegmentWatch> watches,
        IReadOnlySet<Guid> excluded,
        int offset,
        int limit)
    {
        var streamBySegment = playthrough.Segments
            .GroupBy(s => s.SegmentId)
            .ToDictionary(g => g.Key, g => g.First().StreamId);
        var recorded = watches
            .Where(w => streamBySegment.ContainsKey(w.StreamCategoryId))
            .Select(w => (w.ViewerId, StreamId: streamBySegment[w.StreamCategoryId], w.Minutes))
            .ToList();
        var viewers = recorded
            .Where(w => !excluded.Contains(w.ViewerId))
            .GroupBy(w => w.ViewerId)
            .Select(g => new PlaythroughViewer(g.Key, g.Sum(w => w.Minutes), g.Select(w => w.StreamId).Distinct().Count()))
            .OrderByDescending(v => v.Minutes)
            .ThenByDescending(v => v.StreamsCount)
            .ThenBy(v => v.ViewerId)
            .ToList();

        return new PlaythroughAudience(
            recorded.Select(w => w.StreamId).Distinct().Count(),
            viewers.Count,
            viewers.Skip(Math.Max(0, offset)).Take(Math.Clamp(limit, 1, MaxPageSize)).ToList());
    }
}
