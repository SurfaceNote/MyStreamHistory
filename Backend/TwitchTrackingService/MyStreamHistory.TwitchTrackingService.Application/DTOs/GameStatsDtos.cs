using MyStreamHistory.TwitchTrackingService.Domain.Entities;

namespace MyStreamHistory.TwitchTrackingService.Application.DTOs;

/// <summary>One category segment of a stream, with the stream and category it belongs to.</summary>
public sealed record GameSegmentRow(
    Guid TwitchCategoryId,
    string CategoryTwitchId,
    string Name,
    string BoxArtUrl,
    string? IgdbId,
    Guid StreamSessionId,
    int TwitchUserId,
    string StreamerLogin,
    string StreamerDisplayName,
    string? StreamerAvatarUrl,
    string? Language,
    bool SessionIsLive,
    DateTime? SessionLastConfirmedLiveAt,
    DateTime SessionStartedAt,
    DateTime? SessionEndedAt,
    DateTime StartedAt,
    DateTime? EndedAt,
    Guid StreamCategoryId);

/// <summary>A game the site knows but nobody has streamed: an administrator added it.</summary>
public sealed record GameCategoryRow(Guid TwitchCategoryId, string TwitchId, string Name, string BoxArtUrl, string? IgdbId);

/// <summary>A streamer's playthrough of a game; <see cref="StreamsCount"/> counts distinct streams in it.</summary>
public sealed record GamePlaythroughRow(
    Guid TwitchCategoryId,
    int TwitchUserId,
    PlaythroughStatus Status,
    string Title,
    DateTime UpdatedAt,
    int StreamsCount);

/// <summary>Statistics of one game: the summary used by the catalog and the per-streamer rows of the game page.</summary>
public sealed record GameStats(GameSummary Summary, IReadOnlyList<GameStreamerStats> Streamers);

public sealed record GameSummary(
    Guid TwitchCategoryId,
    string TwitchId,
    string Name,
    string BoxArtUrl,
    string? IgdbId,
    double TotalHours,
    double HoursLast30Days,
    int StreamsCount,
    int ChannelsCount,
    // Main languages of the game's streamers, most common first.
    IReadOnlyList<string> Languages,
    int LiveCount,
    int CompletedCount,
    // Null while nobody has streamed the game.
    DateTime? FirstStreamedAt,
    DateTime? LastStreamedAt)
{
    /// <summary>Twitch categories without an IGDB id are not games (Just Chatting, Music, …).</summary>
    public bool IsGame => !string.IsNullOrEmpty(IgdbId);
}

public sealed record GameStreamerStats(
    int TwitchUserId,
    string StreamerLogin,
    string StreamerDisplayName,
    string? StreamerAvatarUrl,
    // Most common language of the streamer's streams with this game; null when none is known.
    string? Language,
    double Hours,
    int StreamsCount,
    DateTime FirstStreamedAt,
    DateTime LastStreamedAt,
    bool IsLiveWithGame,
    GamePlaythroughSummary? Playthrough);

/// <summary>One streamer's history with one game; streams go newest first.</summary>
public sealed record StreamerGameStats(
    GameSummary Summary,
    GameStreamerStats Streamer,
    IReadOnlyList<GameStreamStats> Streams,
    IReadOnlyList<PlaythroughHistory> Playthroughs,
    // What was streamed outside the playthroughs; null when nothing was.
    GameHistory? History);

/// <summary>A streamer's playthrough with its segments; the list is empty for a planned game.</summary>
public sealed record PlaythroughRow(
    Guid Id,
    PlaythroughStatus Status,
    DateTime CreatedAt,
    IReadOnlyList<GameSegmentRow> Segments);

/// <summary>A game stream by stream, oldest first; there is at least one stream.</summary>
public record GameHistory(double Hours, IReadOnlyList<PlaythroughStreamStats> Streams);

/// <summary>The history of one playthrough.</summary>
public sealed record PlaythroughHistory(
    Guid Id,
    int RunNumber,
    PlaythroughStatus Status,
    double Hours,
    IReadOnlyList<PlaythroughStreamStats> Streams) : GameHistory(Hours, Streams);

public sealed record PlaythroughStreamStats(
    Guid StreamSessionId,
    DateTime StartedAt,
    bool IsLiveWithGame,
    double Hours,
    // From the first stream of the history to the end of this one.
    double TotalHours,
    // Full days without the game since the previous stream of the history.
    int DaysSincePrevious,
    IReadOnlyList<Guid> StreamCategoryIds);

/// <summary><see cref="Hours"/> is the time spent on the game, not the length of the whole stream.</summary>
public sealed record GameStreamStats(Guid StreamSessionId, DateTime StartedAt, DateTime? EndedAt, bool IsLiveWithGame, double Hours);

public sealed record GamePlaythroughSummary(PlaythroughStatus Status, string Title, int StreamsCount);
