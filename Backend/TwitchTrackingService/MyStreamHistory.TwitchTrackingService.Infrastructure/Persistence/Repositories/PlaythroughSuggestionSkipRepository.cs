using Microsoft.EntityFrameworkCore;
using MyStreamHistory.TwitchTrackingService.Application.Interfaces;
using MyStreamHistory.TwitchTrackingService.Domain.Entities;

namespace MyStreamHistory.TwitchTrackingService.Infrastructure.Persistence.Repositories;

public class PlaythroughSuggestionSkipRepository(TwitchTrackingDbContext context) : IPlaythroughSuggestionSkipRepository
{
    public Task<Dictionary<Guid, DateTime>> GetByTwitchUserIdAsync(int twitchUserId, CancellationToken cancellationToken = default) =>
        context.PlaythroughSuggestionSkips
            .AsNoTracking()
            .Where(skip => skip.TwitchUserId == twitchUserId)
            .ToDictionaryAsync(skip => skip.TwitchCategoryId, skip => skip.SkippedAt, cancellationToken);

    public async Task SetAsync(int twitchUserId, Guid twitchCategoryId, DateTime skippedAt, CancellationToken cancellationToken = default)
    {
        var skip = await FindAsync(twitchUserId, twitchCategoryId, cancellationToken);
        if (skip == null)
        {
            skip = new PlaythroughSuggestionSkip { TwitchUserId = twitchUserId, TwitchCategoryId = twitchCategoryId };
            context.PlaythroughSuggestionSkips.Add(skip);
        }

        skip.SkippedAt = skippedAt;
    }

    public async Task RemoveAsync(int twitchUserId, Guid twitchCategoryId, CancellationToken cancellationToken = default)
    {
        var skip = await FindAsync(twitchUserId, twitchCategoryId, cancellationToken);
        if (skip != null)
        {
            context.PlaythroughSuggestionSkips.Remove(skip);
        }
    }

    private Task<PlaythroughSuggestionSkip?> FindAsync(int twitchUserId, Guid twitchCategoryId, CancellationToken cancellationToken) =>
        context.PlaythroughSuggestionSkips.FirstOrDefaultAsync(
            skip => skip.TwitchUserId == twitchUserId && skip.TwitchCategoryId == twitchCategoryId,
            cancellationToken);
}
