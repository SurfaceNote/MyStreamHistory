namespace MyStreamHistory.Shared.Base.Contracts.Playthroughs.Requests;

public class SkipPlaythroughSuggestionRequestContract
{
    public int TwitchUserId { get; set; }
    public Guid TwitchCategoryId { get; set; }
    /// <summary>False takes the skip back.</summary>
    public bool Skipped { get; set; } = true;
}
