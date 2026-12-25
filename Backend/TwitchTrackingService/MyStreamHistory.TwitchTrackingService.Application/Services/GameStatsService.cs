using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;

namespace MyStreamHistory.TwitchTrackingService.Application.Services;

public interface IGameStatsService
{
    /// <summary>Statistics of one Twitch category, or null when the site does not know it.</summary>
    Task<GameStats?> GetGameAsync(string categoryTwitchId, CancellationToken cancellationToken = default);

    /// <summary>One streamer's streams of a category, or null when they have not streamed it.</summary>
    Task<StreamerGameStats?> GetStreamerGameAsync(string categoryTwitchId, int twitchUserId, CancellationToken cancellationToken = default);

    /// <summary>Summaries of every game on the site, also without streams; non-game categories are left out.</summary>
    Task<IReadOnlyList<GameSummary>> GetCatalogAsync(CancellationToken cancellationToken = default);
}

public class GameStatsService(IGameStatsRepository repository) : IGameStatsService
{
    public async Task<GameStats?> GetGameAsync(string categoryTwitchId, CancellationToken cancellationToken = default)
    {
        var stats = await BuildAsync(categoryTwitchId, cancellationToken);
        if (stats.Count > 0)
        {
            return stats[0];
        }

        var unstreamed = await repository.GetGamesWithoutStreamsAsync(categoryTwitchId, cancellationToken);
        return unstreamed.Select(GameStatsCalculator.WithoutStreams).FirstOrDefault();
    }

    public async Task<StreamerGameStats?> GetStreamerGameAsync(
        string categoryTwitchId,
        int twitchUserId,
        CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        var segments = await repository.GetSegmentsAsync(categoryTwitchId, cancellationToken);
        var stats = await BuildAsync(segments, now, cancellationToken);
        var game = stats.FirstOrDefault();
        var streamer = game?.Streamers.FirstOrDefault(s => s.TwitchUserId == twitchUserId);
        if (streamer == null)
        {
            return null;
        }

        var own = segments.Where(s => s.TwitchUserId == twitchUserId).ToList();
        var playthroughs = GameStatsCalculator.BuildPlaythroughs(
            await repository.GetStreamerPlaythroughsAsync(categoryTwitchId, twitchUserId, cancellationToken),
            now);
        // By segments, not streams: one stream may hold a part of a playthrough and something outside it.
        var played = playthroughs.SelectMany(p => p.Streams).SelectMany(s => s.StreamCategoryIds).ToHashSet();
        var outside = own.Where(s => !played.Contains(s.StreamCategoryId)).ToList();
        return new StreamerGameStats(
            game!.Summary,
            streamer,
            GameStatsCalculator.BuildStreams(own, now),
            playthroughs,
            outside.Count == 0 ? null : GameStatsCalculator.BuildHistory(outside, now));
    }

    public async Task<IReadOnlyList<GameSummary>> GetCatalogAsync(CancellationToken cancellationToken = default)
    {
        var stats = await BuildAsync(null, cancellationToken);
        var unstreamed = await repository.GetGamesWithoutStreamsAsync(null, cancellationToken);
        return stats
            .Concat(unstreamed.Select(GameStatsCalculator.WithoutStreams))
            .Select(game => game.Summary)
            .Where(summary => summary.IsGame)
            .ToList();
    }

    private async Task<IReadOnlyList<GameStats>> BuildAsync(string? categoryTwitchId, CancellationToken cancellationToken) =>
        await BuildAsync(await repository.GetSegmentsAsync(categoryTwitchId, cancellationToken), DateTime.UtcNow, cancellationToken);

    private async Task<IReadOnlyList<GameStats>> BuildAsync(
        IReadOnlyList<GameSegmentRow> segments,
        DateTime now,
        CancellationToken cancellationToken)
    {
        if (segments.Count == 0)
        {
            return [];
        }

        var categoryIds = segments.Select(s => s.TwitchCategoryId).Distinct().ToList();
        var playthroughs = await repository.GetPlaythroughsAsync(categoryIds, cancellationToken);
        return GameStatsCalculator.Build(segments, playthroughs, now);
    }
}
