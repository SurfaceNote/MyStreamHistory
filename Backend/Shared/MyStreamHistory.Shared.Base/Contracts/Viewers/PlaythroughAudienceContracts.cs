namespace MyStreamHistory.Shared.Base.Contracts.Viewers;

/// <summary>Who was in chat while the given playthroughs were streamed.</summary>
public class GetPlaythroughAudienceRequest
{
    public string StreamerTwitchUserId { get; set; } = string.Empty;
    public List<PlaythroughAudienceQuery> Playthroughs { get; set; } = [];

    /// <summary>Page of <see cref="PlaythroughAudienceDto.Viewers"/>, the same for every playthrough.</summary>
    public int Offset { get; set; }
    public int Limit { get; set; } = 10;
}

public class PlaythroughAudienceQuery
{
    /// <summary>Empty for what was streamed outside playthroughs.</summary>
    public Guid PlaythroughId { get; set; }
    public List<PlaythroughSegmentDto> Segments { get; set; } = [];
}

/// <summary>A category segment (<c>StreamCategory</c>) and the stream it belongs to.</summary>
public class PlaythroughSegmentDto
{
    public Guid SegmentId { get; set; }
    public Guid StreamId { get; set; }
}

public class GetPlaythroughAudienceResponse
{
    public List<PlaythroughAudienceResult> Playthroughs { get; set; } = [];
}

public class PlaythroughAudienceResult
{
    public Guid PlaythroughId { get; set; }
    public PlaythroughAudienceDto Audience { get; set; } = new();
}

/// <summary>Chat accounts of a playthrough without the broadcaster and bots.</summary>
public class PlaythroughAudienceDto
{
    /// <summary>Streams with recorded chat accounts. Fewer than the playthrough has when chat was not collected yet.</summary>
    public int RecordedStreamsCount { get; set; }

    /// <summary>Everyone in chat; <see cref="Viewers"/> holds the requested page of them.</summary>
    public int ViewersCount { get; set; }

    /// <summary>Longest time in chat first.</summary>
    public List<PlaythroughViewerDto> Viewers { get; set; } = [];
}

public class PlaythroughViewerDto
{
    public string TwitchUserId { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string? ProfileImageUrl { get; set; }

    /// <summary>Minutes in chat during the whole playthrough.</summary>
    public int Minutes { get; set; }
    public int StreamsCount { get; set; }

    /// <summary>Level on the streamer's channel (all-time experience), when known.</summary>
    public ViewerLevelDto? Level { get; set; }
}
