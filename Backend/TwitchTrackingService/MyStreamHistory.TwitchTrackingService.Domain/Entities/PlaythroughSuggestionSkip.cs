namespace MyStreamHistory.TwitchTrackingService.Domain.Entities;

/// <summary>
/// The streamer skipped the suggestion to put a game on the shelf. One row per channel and game,
/// with the time of the last skip; <c>PlaythroughRules</c> decides when the game may be suggested again.
/// </summary>
public class PlaythroughSuggestionSkip
{
    public int TwitchUserId { get; set; }
    public Guid TwitchCategoryId { get; set; }
    public DateTime SkippedAt { get; set; }
}
