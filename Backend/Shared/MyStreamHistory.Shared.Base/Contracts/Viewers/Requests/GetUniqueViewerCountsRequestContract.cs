namespace MyStreamHistory.Shared.Base.Contracts.Viewers.Requests;

public class GetUniqueViewerCountsRequestContract
{
    /// <summary>The broadcaster is not counted as a viewer of the own channel.</summary>
    public string StreamerTwitchUserId { get; set; } = string.Empty;
    public List<PlaythroughViewerCountRequestContract> Playthroughs { get; set; } = new();
}

public class PlaythroughViewerCountRequestContract
{
    public Guid PlaythroughId { get; set; }
    public List<Guid> StreamCategoryIds { get; set; } = new();
}
