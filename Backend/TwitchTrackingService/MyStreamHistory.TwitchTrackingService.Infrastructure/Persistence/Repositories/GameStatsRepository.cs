using Microsoft.EntityFrameworkCore;
using MyStreamHistory.TwitchTrackingService.Application.DTOs;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;

namespace MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Repositories;

public class GameStatsRepository(TwitchTrackingDbContext context) : IGameStatsRepository
{
    public async Task<IReadOnlyList<GameSegmentRow>> GetSegmentsAsync(
        string? categoryTwitchId,
        CancellationToken cancellationToken = default)
    {
        var query = context.Set<Domain.Entities.StreamCategory>().AsNoTracking();
        query = categoryTwitchId == null
            ? query.Where(sc => sc.TwitchCategory.IgdbId != null && sc.TwitchCategory.IgdbId != "")
            : query.Where(sc => sc.TwitchCategory.TwitchId == categoryTwitchId);

        return await query
            .Select(sc => new GameSegmentRow(
                sc.TwitchCategoryId,
                sc.TwitchCategory.TwitchId,
                sc.TwitchCategory.Name,
                sc.TwitchCategory.BoxArtUrl,
                sc.TwitchCategory.IgdbId,
                sc.StreamSessionId,
                sc.StreamSession.TwitchUserId,
                sc.StreamSession.StreamerLogin,
                sc.StreamSession.StreamerDisplayName,
                sc.StreamSession.StreamerAvatarUrl,
                sc.StreamSession.Language,
                sc.StreamSession.IsLive,
                sc.StreamSession.LastConfirmedLiveAt,
                sc.StreamSession.StartedAt,
                sc.StreamSession.EndedAt,
                sc.StartedAt,
                sc.EndedAt,
                sc.Id))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<GameCategoryRow>> GetGamesWithoutStreamsAsync(
        string? categoryTwitchId,
        CancellationToken cancellationToken = default) =>
        await context.Set<Domain.Entities.TwitchCategory>()
            .AsNoTracking()
            .Where(c => c.IgdbId != null && c.IgdbId != "" && !c.StreamCategories.Any())
            .Where(c => categoryTwitchId == null || c.TwitchId == categoryTwitchId)
            .Select(c => new GameCategoryRow(c.Id, c.TwitchId, c.Name, c.BoxArtUrl, c.IgdbId))
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<GamePlaythroughRow>> GetPlaythroughsAsync(
        IReadOnlyCollection<Guid> twitchCategoryIds,
        CancellationToken cancellationToken = default)
    {
        return await context.Set<Domain.Entities.Playthrough>()
            .AsNoTracking()
            .Where(p => twitchCategoryIds.Contains(p.TwitchCategoryId))
            .Select(p => new GamePlaythroughRow(
                p.TwitchCategoryId,
                p.TwitchUserId,
                p.Status,
                p.Title,
                p.UpdatedAt,
                p.PlaythroughStreamCategories
                    .Select(psc => psc.StreamCategory.StreamSessionId)
                    .Distinct()
                    .Count()))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<PlaythroughRow>> GetStreamerPlaythroughsAsync(
        string categoryTwitchId,
        int twitchUserId,
        CancellationToken cancellationToken = default)
    {
        var playthroughs = await context.Set<Domain.Entities.Playthrough>()
            .AsNoTracking()
            .Where(p => p.TwitchUserId == twitchUserId && p.TwitchCategory.TwitchId == categoryTwitchId)
            .Select(p => new { p.Id, p.Status, p.CreatedAt })
            .ToListAsync(cancellationToken);
        if (playthroughs.Count == 0)
        {
            return [];
        }

        var ids = playthroughs.Select(p => p.Id).ToList();
        var segments = await context.Set<Domain.Entities.PlaythroughStreamCategory>()
            .AsNoTracking()
            .Where(link => ids.Contains(link.PlaythroughId))
            .Select(link => new
            {
                link.PlaythroughId,
                Row = new GameSegmentRow(
                    link.StreamCategory.TwitchCategoryId,
                    link.StreamCategory.TwitchCategory.TwitchId,
                    link.StreamCategory.TwitchCategory.Name,
                    link.StreamCategory.TwitchCategory.BoxArtUrl,
                    link.StreamCategory.TwitchCategory.IgdbId,
                    link.StreamCategory.StreamSessionId,
                    link.StreamCategory.StreamSession.TwitchUserId,
                    link.StreamCategory.StreamSession.StreamerLogin,
                    link.StreamCategory.StreamSession.StreamerDisplayName,
                    link.StreamCategory.StreamSession.StreamerAvatarUrl,
                    link.StreamCategory.StreamSession.Language,
                    link.StreamCategory.StreamSession.IsLive,
                    link.StreamCategory.StreamSession.LastConfirmedLiveAt,
                    link.StreamCategory.StreamSession.StartedAt,
                    link.StreamCategory.StreamSession.EndedAt,
                    link.StreamCategory.StartedAt,
                    link.StreamCategory.EndedAt,
                    link.StreamCategoryId)
            })
            .ToListAsync(cancellationToken);
        var byPlaythrough = segments.ToLookup(s => s.PlaythroughId, s => s.Row);

        return playthroughs
            .Select(p => new PlaythroughRow(p.Id, p.Status, p.CreatedAt, byPlaythrough[p.Id].ToList()))
            .ToList();
    }
}
