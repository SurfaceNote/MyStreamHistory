namespace MyStreamHistory.Shared.Base.Contracts.StreamSessions.Responses;

public class LatestStreamDto
{
    public int TwitchUserId { get; set; }
    public DateTime StartedAt { get; set; }
    /// <summary>The category that was streamed last; null when none was recorded.</summary>
    public string? CategoryName { get; set; }
    /// <summary>ISO 639-1 code from Twitch, "other" or null when unknown.</summary>
    public string? Language { get; set; }
}

public class GetLiveStreamersResponseContract
{
    public List<int> TwitchUserIds { get; set; } = new();

    /// <summary>The latest recorded stream of every channel that has one.</summary>
    public List<LatestStreamDto> LatestStreams { get; set; } = new();
}
