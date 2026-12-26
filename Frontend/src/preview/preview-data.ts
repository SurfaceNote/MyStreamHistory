import { gameIdFromSegment } from '../app/pages/game/game-path';
import { LANGUAGES, Language, languageFromUrl, unlocalizedPath } from '../app/i18n/languages';
import { LocaleText } from '../app/i18n/locale-text';
import { TranslationKey } from '../app/i18n/translations';
import { GamePage, StreamerGame } from '../app/models/game.model';
import { PlaythroughStatus } from '../app/models/playthrough.model';
import { StreamDetails } from '../app/models/stream-details.model';
import { StreamerShortDTO } from '../app/models/streamer-short.dto';
import { StreamerStatistics } from '../app/models/streamer-statistics.model';

export interface PreviewStat { value: string; label: string; }

/** What is drawn on a preview image. Viewers are never named: the image spreads further than the page. */
export interface PreviewCard {
  title: string;
  /** Up to two lines under the title. */
  text?: string;
  person?: { name: string; avatarUrl?: string | null };
  badge?: { label: string; tone: 'live' | PlaythroughStatus };
  stats: PreviewStat[];
  /** Box arts; one is drawn large, several side by side. Null when there is no picture. */
  art: { name: string; url: string | null }[];
}

export type PreviewTarget =
  | { kind: 'site' }
  | { kind: 'profile'; id: string }
  | { kind: 'stream'; id: string }
  | { kind: 'game'; id: string }
  | { kind: 'streamerGame'; id: string; gameId: string };

/** Loads `data` of a public API response; throws `PreviewNotFound` when there is no such page. */
export type PreviewApi = <T>(path: string) => Promise<T>;
export class PreviewNotFound extends Error {}

/** Path after `/og`; null when no page like that has an image. */
export function previewTarget(path: string): { target: PreviewTarget; language: Language } | null {
  const language = languageFromUrl(path);
  const page = unlocalizedPath(path).replace(/\/$/, '') || '/';
  if (page === '/') return { language, target: { kind: 'site' } };
  let match = /^\/profile\/(\d{1,10})$/.exec(page);
  if (match) return { language, target: { kind: 'profile', id: match[1] } };
  match = /^\/stream\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(page);
  if (match) return { language, target: { kind: 'stream', id: match[1].toLowerCase() } };
  match = /^\/(?:profile\/(\d{1,10})\/)?game\/([^/]+)$/.exec(page);
  const gameId = gameIdFromSegment(match?.[2]);
  if (!match || !gameId) return null;
  return { language, target: match[1] ? { kind: 'streamerGame', id: match[1], gameId } : { kind: 'game', id: gameId } };
}

class PreviewText extends LocaleText {
  constructor(private readonly code: Language) { super(); }
  readonly language = () => this.code;
  readonly locale = () => LANGUAGES.find(item => item.code === this.code)!.locale;
  /** UTC, like the page rendered on the server; without the Russian "г.". Never split between lines. */
  date(value: string | Date): string {
    return this.unbroken(new Date(value).toLocaleDateString(this.locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/\s*г\.$/, ''));
  }
  count(noun: 'streams' | 'games' | 'hours' | 'chatAccounts', value: number): PreviewStat {
    return { value: this.number(value, 0), label: this.countLabel(noun, value) };
  }
  /** Whole hours; less than an hour is shown in minutes, never as "0 hours". */
  time(minutes: number): PreviewStat {
    return minutes >= 60 ? this.count('hours', Math.round(minutes / 60)) : { value: this.duration(minutes), label: this.t('ui.duration') };
  }
}

const statusLabels: Record<PlaythroughStatus, TranslationKey> = {
  Playing: 'ui.playing', Completed: 'ui.completed', Planned: 'ui.planned', Dropped: 'ui.dropped'
};

function art(items: { name: string; boxArtUrl?: string | null }[], limit = 3): PreviewCard['art'] {
  return items.slice(0, limit).map(item => ({
    name: item.name, url: item.boxArtUrl ? item.boxArtUrl.replace('{width}', '285').replace('{height}', '380') : null
  }));
}

export async function previewCard(target: PreviewTarget, language: Language, playthroughId: string | null, api: PreviewApi): Promise<PreviewCard> {
  const text = new PreviewText(language);
  switch (target.kind) {
    case 'site':
      return { title: text.t('home.title1') + ' ' + text.t('home.title2'), text: text.t('home.intro'), stats: [], art: [] };
    case 'profile': {
      const [streamer, stats] = await Promise.all([
        api<StreamerShortDTO>(`/user/${target.id}`), api<StreamerStatistics>(`/user/${target.id}/statistics?period=30d`)
      ]);
      // Twitch categories without an IGDB id are not games: Just Chatting, Music and so on.
      const games = (stats.categories as { name: string; boxArtUrl: string; totalHours: number; igdbId?: string | null }[]).filter(item => item.igdbId);
      return {
        title: streamer.displayName,
        person: { name: streamer.displayName, avatarUrl: streamer.avatar },
        text: streamer.statisticsSince ? text.t('stats.since', { date: text.date(streamer.statisticsSince) }) : undefined,
        stats: stats.totalStreamsCount ? [
          text.time(stats.totalStreamedHours * 60), text.count('streams', stats.totalStreamsCount), text.count('games', stats.totalUniqueGamesCount)
        ] : [],
        art: art([...games].sort((a, b) => b.totalHours - a.totalHours))
      };
    }
    case 'stream': {
      const stream = await api<StreamDetails>(`/streams/${target.id}`);
      const end = stream.endedAt ? +new Date(stream.endedAt) : Date.now();
      const games = [...new Map(stream.categories.map(item => [item.twitchId, item])).values()];
      const chat = stream.viewers.filter(viewer => !viewer.isBroadcaster && !viewer.isBot).length;
      return {
        title: text.date(stream.startedAt),
        person: { name: stream.streamerDisplayName, avatarUrl: stream.streamerAvatarUrl },
        badge: stream.isLive ? { label: text.t('ui.liveLabel'), tone: 'live' } : undefined,
        stats: [
          { value: text.duration((end - +new Date(stream.startedAt)) / 60000), label: text.t('ui.duration') },
          ...(chat ? [text.count('chatAccounts', chat)] : [])
        ],
        art: art(games)
      };
    }
    case 'game': {
      const { summary } = await api<GamePage>(`/games/${target.id}`);
      return {
        title: summary.name,
        stats: summary.streamsCount ? [
          { value: text.number(summary.totalHours, summary.totalHours < 10 ? 1 : 0), label: text.t('game.totalHours') },
          { value: text.number(summary.channelsCount, 0), label: text.t('game.channels') },
          ...(summary.completedCount ? [{ value: text.number(summary.completedCount, 0), label: text.t('game.completedBy') }] : [])
        ] : [],
        art: art([summary])
      };
    }
    case 'streamerGame': {
      const { summary, streamer, playthroughs = [], history } = await api<StreamerGame>(`/user/${target.id}/games/${target.gameId}`);
      const run = playthroughs.find(item => item.id === playthroughId) ?? (playthroughId === 'none' && history ? undefined : playthroughs.at(-1));
      const shown = run ?? history;
      return {
        title: summary.name,
        person: { name: streamer.streamerDisplayName, avatarUrl: streamer.streamerAvatarUrl },
        badge: run ? { label: text.t(statusLabels[run.status]), tone: run.status } : undefined,
        stats: shown ? [
          text.time(shown.minutes), text.count('streams', shown.streams.length),
          ...(shown.audience?.viewersCount ? [text.count('chatAccounts', shown.audience.viewersCount)] : [])
        ] : [],
        art: art([summary])
      };
    }
  }
}
