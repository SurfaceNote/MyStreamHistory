using MyStreamHistory.TwitchTrackingService.Application.DTOs;

namespace MyStreamHistory.TwitchTrackingService.Application.Interfaces;

public interface IGameStatsRepository
{
    /// <summary>
    /// Category segments of one category (<paramref name="categoryTwitchId"/>), or of every game
    /// (categories with an IGDB id) when it is null.
    /// </summary>
    Task<IReadOnlyList<GameSegmentRow>> GetSegmentsAsync(string? categoryTwitchId, CancellationToken cancellationToken = default);

    /// <summary>Games (categories with an IGDB id) without a single stream: one of them, or all when the id is null.</summary>
    Task<IReadOnlyList<GameCategoryRow>> GetGamesWithoutStreamsAsync(string? categoryTwitchId, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<GamePlaythroughRow>> GetPlaythroughsAsync(
        IReadOnlyCollection<Guid> twitchCategoryIds,
        CancellationToken cancellationToken = default);

    /// <summary>One streamer's playthroughs of a category with their segments.</summary>
    Task<IReadOnlyList<PlaythroughRow>> GetStreamerPlaythroughsAsync(
        string categoryTwitchId,
        int twitchUserId,
        CancellationToken cancellationToken = default);
}
