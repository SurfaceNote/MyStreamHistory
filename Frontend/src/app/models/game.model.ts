import { PlaythroughStatus } from './playthrough.model';
import { ViewerLevel } from './viewer-stats.model';

/** Statistics of one Twitch category across every streamer on the site (`GET /games/{twitchId}`). */
export interface GameSummary {
  twitchId: string;
  name: string;
  boxArtUrl: string;
  igdbId?: string | null;
  /** False for Twitch categories that are not games (Just Chatting, Music, …). */
  isGame: boolean;
  totalHours: number;
  hoursLast30Days: number;
  streamsCount: number;
  channelsCount: number;
  /** Main languages of the game's streamers, most common first. */
  languages: string[];
  liveCount: number;
  completedCount: number;
  /** Null, like the last date, for a game added in the admin panel that nobody has streamed yet. */
  firstStreamedAt: string | null;
  lastStreamedAt: string | null;
}

export interface GamePlaythrough {
  status: PlaythroughStatus;
  title: string;
  streamsCount: number;
}

export interface GameStreamer {
  twitchUserId: number;
  streamerLogin: string;
  streamerDisplayName: string;
  streamerAvatarUrl?: string | null;
  /** Most common language of the streamer's streams with this game. */
  language?: string | null;
  hours: number;
  streamsCount: number;
  firstStreamedAt: string;
  lastStreamedAt: string;
  isLiveWithGame: boolean;
  playthrough?: GamePlaythrough | null;
}

/** One streamer's history with one game (`GET /user/{id}/games/{gameId}`). */
export interface StreamerGame {
  /** The game across the whole site. */
  summary: GameSummary;
  streamer: GameStreamer;
  /** Newest first. */
  streams: StreamerGameStream[];
  /** Playthroughs with at least one stream, in the order they were started. */
  playthroughs?: StreamerGamePlaythrough[];
  /** What was streamed outside playthroughs: everything when there are none; null when nothing is left. */
  history?: StreamerGameHistory | null;
}

/** How a streamer went through the game stream by stream and who was in chat. */
export interface StreamerGameHistory {
  minutes: number;
  /** Oldest first. The last stream of a completed playthrough is its finale. */
  streams: PlaythroughStream[];
  /** Null when the audience could not be loaded. */
  audience?: PlaythroughAudience | null;
}

export interface StreamerGamePlaythrough extends StreamerGameHistory {
  id: string;
  /** The same number as on the profile shelf. */
  runNumber: number;
  status: PlaythroughStatus;
}

export interface PlaythroughStream {
  id: string;
  startedAt: string;
  isLive: boolean;
  minutes: number;
  /** Minutes on the game from the first stream to the end of this stream. */
  totalMinutes: number;
  /** Full days without the game since the previous stream. */
  daysSincePrevious: number;
}

/** Chat accounts without the broadcaster and bots. */
export interface PlaythroughAudience {
  /** Streams with recorded chat accounts. */
  recordedStreamsCount: number;
  viewersCount: number;
  /** The first of them, longest time in chat first; the rest is loaded in pages. */
  viewers: PlaythroughViewer[];
}

export interface PlaythroughViewer {
  twitchUserId: string;
  displayName: string;
  profileImageUrl?: string | null;
  minutes: number;
  streamsCount: number;
  level?: ViewerLevel | null;
}

export interface StreamerGameStream {
  id: string;
  startedAt: string;
  endedAt?: string | null;
  isLive: boolean;
  /** Minutes spent on the game, not the length of the whole stream. */
  minutes: number;
}

export type GamesCatalogFilter = 'all' | 'live' | 'completed';
export type GamesCatalogSort = 'popular' | 'recent' | 'hours';

export interface GamesCatalogQuery {
  search?: string | null;
  lang?: string | null;
  filter?: GamesCatalogFilter;
  sort?: GamesCatalogSort;
  page?: number;
  pageSize?: number;
}

/** `GET /games`: one page of games streamed on the site; non-game categories are left out. */
export interface GamesCatalog {
  page: number;
  pageSize: number;
  /** Games matching the query, across all pages. */
  totalCount: number;
  /** Games in the whole catalog, before search and filters. */
  catalogCount: number;
  /** Languages of the whole catalog with their number of games, most common first. */
  languages: { language: string; gamesCount: number }[];
  items: GameSummary[];
}

export interface GamePage {
  summary: GameSummary;
  /** Live with the game first, then by the latest stream. */
  streamers: GameStreamer[];
}
