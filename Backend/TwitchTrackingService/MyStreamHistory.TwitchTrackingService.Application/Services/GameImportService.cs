using Microsoft.Extensions.Logging;
using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;

namespace MyStreamHistory.TwitchTrackingService.Application.Services;

public sealed record FoundGame(TwitchGameDataDto Game, bool OnSite);

public enum GameImportResult { Added, AlreadyOnSite, NotFound, NotAGame }

/// <summary>
/// Adds a game before anyone streams it. The record is the same one stream tracking creates on the first
/// stream (<see cref="CategoryTrackingService"/>), so later streams of the game attach to it.
/// </summary>
public interface IGameImportService
{
    /// <summary>Twitch categories matching the query, best first; throws when Twitch cannot be asked.</summary>
    Task<IReadOnlyList<FoundGame>> SearchAsync(string query, CancellationToken cancellationToken = default);

    Task<(GameImportResult Result, TwitchGameDataDto? Game)> AddAsync(string twitchId, CancellationToken cancellationToken = default);
}

public class GameImportService(
    ITwitchApiClient twitch,
    ITwitchCategoryRepository categories,
    ILogger<GameImportService> logger) : IGameImportService
{
    public async Task<IReadOnlyList<FoundGame>> SearchAsync(string query, CancellationToken cancellationToken = default)
    {
        var ids = await twitch.SearchCategoryIdsAsync(query, cancellationToken);
        if (ids.Count == 0)
        {
            return [];
        }

        var games = (await twitch.GetGamesAsync(ids, cancellationToken)).DistinctBy(g => g.Id).ToDictionary(g => g.Id);
        if (games.Count == 0)
        {
            // GetGamesAsync logs its failures and returns nothing; these ids come from Twitch itself.
            throw new InvalidOperationException("Twitch returned no data for the categories it had found.");
        }

        var onSite = (await categories.GetByTwitchIdsAsync(ids, cancellationToken))
            .Where(c => !string.IsNullOrEmpty(c.IgdbId))
            .Select(c => c.TwitchId)
            .ToHashSet();
        return ids.Distinct().Where(games.ContainsKey).Select(id => new FoundGame(games[id], onSite.Contains(id))).ToList();
    }

    public async Task<(GameImportResult Result, TwitchGameDataDto? Game)> AddAsync(
        string twitchId,
        CancellationToken cancellationToken = default)
    {
        var game = (await twitch.GetGamesAsync([twitchId], cancellationToken)).FirstOrDefault();
        if (game == null)
        {
            return (GameImportResult.NotFound, null);
        }

        if (string.IsNullOrEmpty(game.IgdbId))
        {
            return (GameImportResult.NotAGame, game);
        }

        var existing = await FindAsync(twitchId, cancellationToken);
        if (existing == null)
        {
            try
            {
                await categories.AddRangeAsync(
                    [new TwitchCategory { TwitchId = game.Id, Name = game.Name, BoxArtUrl = game.BoxArtUrl, IgdbId = game.IgdbId }],
                    cancellationToken);
                logger.LogInformation("Added game {GameName} ({TwitchId}) without a stream", game.Name, game.Id);
                return (GameImportResult.Added, game);
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // Someone may have started streaming the game at this very moment: the unique Twitch id decides.
                existing = await FindAsync(twitchId, cancellationToken);
                if (existing == null)
                {
                    throw;
                }
            }
        }

        if (!string.IsNullOrEmpty(existing.IgdbId))
        {
            return (GameImportResult.AlreadyOnSite, game);
        }

        // Saved without details when Twitch did not answer during a stream, so the site hid it as a non-game.
        existing.Name = game.Name;
        existing.BoxArtUrl = game.BoxArtUrl;
        existing.IgdbId = game.IgdbId;
        await categories.UpdateRangeAsync([existing], cancellationToken);
        logger.LogInformation("Completed the data of game {GameName} ({TwitchId})", game.Name, game.Id);
        return (GameImportResult.Added, game);
    }

    private async Task<TwitchCategory?> FindAsync(string twitchId, CancellationToken cancellationToken) =>
        (await categories.GetByTwitchIdsAsync([twitchId], cancellationToken)).FirstOrDefault();
}
