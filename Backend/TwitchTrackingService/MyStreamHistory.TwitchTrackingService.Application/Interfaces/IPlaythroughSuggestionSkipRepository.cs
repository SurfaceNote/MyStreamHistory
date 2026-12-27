namespace MyStreamHistory.TwitchTrackingService.Application.Interfaces;

public interface IPlaythroughSuggestionSkipRepository
{
    /// <summary>Time of the last skip by game (TwitchCategory id).</summary>
    Task<Dictionary<Guid, DateTime>> GetByTwitchUserIdAsync(int twitchUserId, CancellationToken cancellationToken = default);
    Task SetAsync(int twitchUserId, Guid twitchCategoryId, DateTime skippedAt, CancellationToken cancellationToken = default);
    Task RemoveAsync(int twitchUserId, Guid twitchCategoryId, CancellationToken cancellationToken = default);
}
