using MyStreamHistory.Shared.Base.Contracts.Viewers;

namespace MyStreamHistory.Shared.Base.Contracts.Games;

/// <summary>Game page: statistics of one Twitch category across every streamer on the site.</summary>
public class GetGamePageRequest
{
    public string CategoryTwitchId { get; set; } = "";
}

public class GetGamePageResponse
{
    /// <summary>Null when the site does not know the game. A game nobody has streamed yet has no streamers.</summary>
    public GamePageDto? Game { get; set; }
}

public class GamePageDto
{
    public GameSummaryDto Summary { get; set; } = new();

    /// <summary>Live with the game first, then by the latest stream.</summary>
    public List<GameStreamerDto> Streamers { get; set; } = [];
}

public enum GamesCatalogFilter
{
    All = 0,
    /// <summary>Someone is streaming the game right now.</summary>
    Live = 1,
    /// <summary>At least one streamer has completed the game.</summary>
    Completed = 2
}

public enum GamesCatalogSort
{
    /// <summary>Most hours streamed in the last 30 days.</summary>
    Popular = 0,
    /// <summary>Streamed most recently.</summary>
    Recent = 1,
    /// <summary>Most hours streamed in total.</summary>
    Hours = 2
}

/// <summary>Games catalog: games streamed on the site or added by an administrator; non-game categories are left out.</summary>
public class GetGamesCatalogRequest
{
    /// <summary>Case-insensitive part of the game name.</summary>
    public string? Search { get; set; }

    /// <summary>ISO 639-1 code; keeps games that have a streamer whose main language it is.</summary>
    public string? Language { get; set; }

    public GamesCatalogFilter Filter { get; set; } = GamesCatalogFilter.All;
    public GamesCatalogSort Sort { get; set; } = GamesCatalogSort.Popular;
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 48;
}

public class GetGamesCatalogResponse
{
    public int Page { get; set; }
    public int PageSize { get; set; }

    /// <summary>Games matching the request, across all pages.</summary>
    public int TotalCount { get; set; }

    /// <summary>Number of games in the whole catalog, before search and filters.</summary>
    public int CatalogCount { get; set; }

    /// <summary>Languages present in the whole catalog with their number of games, most common first.</summary>
    public List<GameLanguageCountDto> Languages { get; set; } = [];

    public List<GameSummaryDto> Items { get; set; } = [];
}

public class GameLanguageCountDto
{
    public string Language { get; set; } = "";
    public int GamesCount { get; set; }
}

public class GameSummaryDto
{
    public string TwitchId { get; set; } = "";
    public string Name { get; set; } = "";
    public string BoxArtUrl { get; set; } = "";
    public string? IgdbId { get; set; }

    /// <summary>False for Twitch categories that are not games (Just Chatting, Music, …).</summary>
    public bool IsGame { get; set; }

    public double TotalHours { get; set; }
    public double HoursLast30Days { get; set; }
    public int StreamsCount { get; set; }
    public int ChannelsCount { get; set; }

    /// <summary>Main languages of the game's streamers, most common first.</summary>
    public List<string> Languages { get; set; } = [];

    /// <summary>Streamers streaming the game right now.</summary>
    public int LiveCount { get; set; }

    /// <summary>Streamers who have completed the game.</summary>
    public int CompletedCount { get; set; }

    /// <summary>Null, like the last date, while nobody has streamed the game.</summary>
    public DateTime? FirstStreamedAt { get; set; }
    public DateTime? LastStreamedAt { get; set; }
}

public class GameStreamerDto
{
    public int TwitchUserId { get; set; }
    public string StreamerLogin { get; set; } = "";
    public string StreamerDisplayName { get; set; } = "";
    public string? StreamerAvatarUrl { get; set; }

    /// <summary>Most common language of the streamer's streams with this game.</summary>
    public string? Language { get; set; }

    public double Hours { get; set; }
    public int StreamsCount { get; set; }
    public DateTime FirstStreamedAt { get; set; }
    public DateTime LastStreamedAt { get; set; }
    public bool IsLiveWithGame { get; set; }
    public GamePlaythroughDto? Playthrough { get; set; }
}

public class GamePlaythroughDto
{
    /// <summary>Playing, Planned, Dropped or Completed.</summary>
    public string Status { get; set; } = "";
    public string Title { get; set; } = "";
    public int StreamsCount { get; set; }
}

/// <summary>One streamer's history with one game: every stream they played it on.</summary>
public class GetStreamerGameRequest
{
    public string CategoryTwitchId { get; set; } = "";
    public int TwitchUserId { get; set; }
}

public class GetStreamerGameResponse
{
    /// <summary>Null when the streamer has not streamed the category.</summary>
    public StreamerGameDto? Game { get; set; }

    /// <summary>
    /// Stream segments of <see cref="StreamerGameDto.Playthroughs"/> and, under an empty id, of <see cref="StreamerGameDto.History"/>; Gateway asks ViewerService about them.
    /// </summary>
    public List<PlaythroughAudienceQuery> PlaythroughSegments { get; set; } = [];
}

public class StreamerGameDto
{
    /// <summary>The game across the whole site, as on its own page.</summary>
    public GameSummaryDto Summary { get; set; } = new();
    public GameStreamerDto Streamer { get; set; } = new();

    /// <summary>Newest first.</summary>
    public List<StreamerGameStreamDto> Streams { get; set; } = [];

    /// <summary>Playthroughs with at least one stream, in the order they were started.</summary>
    public List<StreamerGamePlaythroughDto> Playthroughs { get; set; } = [];

    /// <summary>What was streamed outside playthroughs: everything when there are none; null when nothing is left.</summary>
    public StreamerGameHistoryDto? History { get; set; }
}

/// <summary>How a streamer went through a game stream by stream and who was in chat.</summary>
public class StreamerGameHistoryDto
{
    /// <summary>Minutes spent on the game in these streams.</summary>
    public int Minutes { get; set; }

    /// <summary>Oldest first. The last stream of a completed playthrough is its finale.</summary>
    public List<PlaythroughStreamDto> Streams { get; set; } = [];

    /// <summary>Null when the audience could not be loaded.</summary>
    public PlaythroughAudienceDto? Audience { get; set; }
}

/// <summary>The history of one playthrough.</summary>
public class StreamerGamePlaythroughDto : StreamerGameHistoryDto
{
    public Guid Id { get; set; }

    /// <summary>1-based number among the streamer's playthroughs of the game, the same as on the profile shelf.</summary>
    public int RunNumber { get; set; }

    /// <summary>Playing, Planned, Dropped or Completed.</summary>
    public string Status { get; set; } = "";
}

public class PlaythroughStreamDto
{
    public Guid Id { get; set; }
    public DateTime StartedAt { get; set; }

    /// <summary>The game is being streamed right now.</summary>
    public bool IsLive { get; set; }

    /// <summary>Minutes spent on the game in this stream.</summary>
    public int Minutes { get; set; }

    /// <summary>Minutes spent on the game from the first stream of the history to the end of this stream.</summary>
    public int TotalMinutes { get; set; }

    /// <summary>Full days without the game since the previous stream of the history.</summary>
    public int DaysSincePrevious { get; set; }
}

public class StreamerGameStreamDto
{
    public Guid Id { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }

    /// <summary>The game is being streamed right now.</summary>
    public bool IsLive { get; set; }

    /// <summary>Minutes spent on the game, not the length of the whole stream.</summary>
    public int Minutes { get; set; }
}

/// <summary>Admin: searches Twitch categories by name, to add a game nobody has streamed yet.</summary>
public class SearchTwitchGamesRequest
{
    public string Query { get; set; } = "";
}

public class SearchTwitchGamesResponse
{
    /// <summary>False when Twitch could not be asked.</summary>
    public bool Available { get; set; }
    public List<TwitchGameDto> Games { get; set; } = [];
}

public class TwitchGameDto
{
    public string TwitchId { get; set; } = "";
    public string Name { get; set; } = "";
    public string BoxArtUrl { get; set; } = "";

    /// <summary>False for categories without an IGDB id: the site does not show them as games.</summary>
    public bool IsGame { get; set; }

    /// <summary>The game already has a page on the site.</summary>
    public bool OnSite { get; set; }
}

/// <summary>Admin: adds a game by its Twitch category id; its data comes from Twitch, as for streamed games.</summary>
public class AddGameRequest
{
    public string TwitchId { get; set; } = "";
}

public enum AddGameResult
{
    Added = 0,
    AlreadyOnSite = 1,
    /// <summary>Twitch returned nothing for the id: it is unknown or Twitch is unavailable.</summary>
    NotFound = 2,
    /// <summary>The category has no IGDB id.</summary>
    NotAGame = 3
}

public class AddGameResponse
{
    public AddGameResult Result { get; set; }
    public TwitchGameDto? Game { get; set; }
}

/// <summary>Asks for the game pages that search engines may index.</summary>
public class GetGameSitemapRequest
{
}

public class GetGameSitemapResponse
{
    public List<GameSitemapEntryDto> Games { get; set; } = new();
}

public class GameSitemapEntryDto
{
    public string TwitchId { get; set; } = "";
    public string Name { get; set; } = "";
    public DateTime LastStreamedAt { get; set; }
}
