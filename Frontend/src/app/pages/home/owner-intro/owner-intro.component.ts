import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, finalize, forkJoin, map, Observable, of, switchMap } from 'rxjs';
import { AuthService } from '../../../auth/auth.service';
import { GameArtComponent } from '../../../components/game-art/game-art.component';
import { PlaythroughSuggestionsComponent } from '../../../components/playthrough-suggestions/playthrough-suggestions.component';
import { LocaleService } from '../../../i18n/locale.service';
import { LocalPathPipe, TranslatePipe } from '../../../i18n/translate.pipe';
import { TranslationKey } from '../../../i18n/translations';
import { PlaythroughStatistics } from '../../../models/playthrough-statistics.model';
import { Playthrough, PlaythroughSettings, PlaythroughStatus } from '../../../models/playthrough.model';
import { RecapViewer, StreamRecap } from '../../../models/stream-recap.model';
import { StreamSession } from '../../../models/stream-session.model';
import { StreamerShortDTO } from '../../../models/streamer-short.dto';
import { StreamerStatistics } from '../../../models/streamer-statistics.model';
import { AnalyticsService } from '../../../service/analytics.service';
import { SettingsService } from '../../../service/settings.service';
import { StreamerService } from '../../../service/streamer.service';
import { GamePathPipe } from '../../game/game-path.pipe';
import { countDelta, durationDelta } from '../../stream-detail/recap-delta';

const DAY_MS = 86_400_000;
/** A stream older than this is no longer news, and a playthrough without streams for as long is asked about. */
const RECENT_DAYS = 30;
/** Shorter broadcasts are usually tests and restarts. */
const MIN_STREAM_MINUTES = 15;
const PLAYING_SHOWN = 2;
/** Playthrough and suggestion cards that fit the panel together. */
const PANEL_CARDS = 2;
const TOP_GAMES = 3;

interface LastStream {
  stream: StreamSession;
  recap: StreamRecap | null;
  minutes: number;
  game: string;
  boxArtUrl: string;
  /** Place of the stream in its playthrough, or 0. */
  playthroughStream: number;
  otherGames: number;
}

/** `failed`: the streams could not be loaded, so nothing is claimed about them. */
type OwnerState = 'loading' | 'failed' | 'new' | 'recent' | 'idle';

interface SetupStep {
  id: 'profile' | 'overlay' | 'playthroughs';
  label: TranslationKey;
  hint: TranslationKey;
  done: boolean;
}

/** The home page banner for a signed-in streamer: the last stream and what to do next. Browser only. */
@Component({
  selector: 'app-owner-intro',
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, LocalPathPipe, GamePathPipe, GameArtComponent, PlaythroughSuggestionsComponent],
  templateUrl: './owner-intro.component.html',
  styleUrl: './owner-intro.component.scss',
})
export class OwnerIntroComponent implements OnInit {
  readonly locale = inject(LocaleService);
  private readonly auth = inject(AuthService);
  private readonly streamers = inject(StreamerService);
  private readonly settings = inject(SettingsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly twitchId = input.required<string>();
  /** The owner in the channel directory, once it is loaded. */
  readonly streamer = input<StreamerShortDTO>();
  /** A channel with history to show to a newcomer. */
  readonly exampleId = input<number>();

  private readonly username = this.auth.getUsernameFromToken() ?? '';
  readonly name = computed(() => this.streamer()?.displayName || this.username);

  readonly state = signal<OwnerState>('loading');
  readonly last = signal<LastStream | null>(null);
  readonly lastStreamAt = signal('');
  readonly panelLoading = signal(true);
  readonly statistics = signal<StreamerStatistics | null>(null);
  readonly playthroughs = signal<PlaythroughSettings | null>(null);
  /** Kept on after the last suggestion is handled, so its message and undo stay. */
  readonly suggesting = signal(false);
  /** Fixed for the visit: an answered question changes in place instead of being replaced. */
  readonly stale = signal<PlaythroughStatistics[]>([]);
  readonly answers = signal<Readonly<Record<string, PlaythroughStatus>>>({});
  readonly savingId = signal<string | null>(null);
  readonly answerFailed = signal(false);
  readonly steps = signal<SetupStep[]>([]);

  readonly playing = computed(() => {
    const now = Date.now();
    return (this.statistics()?.playthroughs ?? [])
      .filter((game) => game.status === 'Playing' && !this.isStale(game, now))
      .sort((a, b) => (b.lastStreamStartedAt ?? '').localeCompare(a.lastStreamStartedAt ?? ''));
  });
  readonly playingShown = computed(() => this.playing().slice(0, PLAYING_SHOWN));
  readonly topGames = computed(() => {
    if (this.playing().length || this.stale().length || this.suggesting()) return [];
    // Just Chatting and other categories without a game have no IGDB id.
    return (this.statistics()?.categories ?? []).filter((category) => category.igdbId)
      .sort((a, b) => b.totalHours - a.totalHours).slice(0, TOP_GAMES);
  });
  /** The last 30 days; hidden when there was nothing. */
  readonly month = computed(() => {
    const month = this.statistics()?.dashboard;
    return month?.totalStreamsCount ? month : null;
  });
  readonly hasPanel = computed(() => this.panelLoading() || this.state() === 'new' || this.playing().length > 0 || this.stale().length > 0 ||
    this.suggesting() || this.topGames().length > 0 || !!this.month());

  readonly staleAnswers: readonly { status: PlaythroughStatus; label: TranslationKey }[] = [
    { status: 'Completed', label: 'suggest.completed' },
    { status: 'Dropped', label: 'suggest.dropped' },
    { status: 'Playing', label: 'mine.stillPlaying' },
  ];

  ngOnInit(): void {
    this.loadLastStream();
    this.loadPanel();
  }

  private get id(): number {
    return Number(this.twitchId());
  }

  private loadLastStream(): void {
    this.streamers.getRecentStreams(this.id, 10).pipe(
      switchMap((streams) => {
        if (!streams.length) return of({ state: 'new' as const, last: null, at: '' });
        const at = streams.reduce((latest, stream) => stream.startedAt > latest ? stream.startedAt : latest, '');
        const stream = this.pickStream(streams);
        if (!stream) return of({ state: 'idle' as const, last: null, at });
        // The card is complete without the recap, only shorter.
        return this.optional(this.streamers.getStreamRecap(stream.id), 'stream recap')
          .pipe(map((recap) => ({ state: 'recent' as const, last: this.describe(stream, recap), at })));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ state, last, at }) => {
        this.last.set(last);
        this.lastStreamAt.set(at);
        this.state.set(state);
        if (state === 'new') this.loadSteps();
      },
      error: (err) => {
        console.error('Error loading the owner\'s streams', err);
        this.state.set('failed');
      },
    });
  }

  private pickStream(streams: StreamSession[]): StreamSession | undefined {
    const since = Date.now() - RECENT_DAYS * DAY_MS;
    return streams.find((stream) => stream.isLive) ?? [...streams]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .find((stream) => Date.parse(stream.startedAt) >= since && this.minutes(stream) >= MIN_STREAM_MINUTES);
  }

  private minutes(stream: StreamSession): number {
    const end = stream.endedAt && !stream.isLive ? Date.parse(stream.endedAt) : Date.now();
    return Math.max(0, (end - Date.parse(stream.startedAt)) / 60_000);
  }

  private describe(stream: StreamSession, recap: StreamRecap | null): LastStream {
    const games = (stream.categories ?? []).filter((category) => category.igdbId);
    const playthrough = recap?.playthroughs[0];
    const main = games[0] ?? stream.categories?.[0];
    const game = playthrough?.gameName ?? main?.name ?? stream.gameName ?? '';
    return {
      stream,
      recap,
      minutes: recap?.durationMinutes ?? this.minutes(stream),
      game,
      boxArtUrl: playthrough?.boxArtUrl ?? main?.boxArtUrl ?? '',
      playthroughStream: playthrough?.streamNumber ?? 0,
      otherGames: new Set(games.map((category) => category.name).filter((name) => name !== game)).size,
    };
  }

  private loadPanel(): void {
    forkJoin({
      statistics: this.optional(this.streamers.getStreamerStatistics(this.id, '30d'), 'statistics'),
      playthroughs: this.optional(this.settings.getPlaythroughs(), 'playthroughs'),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(({ statistics, playthroughs }) => {
      this.statistics.set(statistics);
      this.playthroughs.set(playthroughs);
      this.suggesting.set(!!playthroughs?.availableGames.some((game) => game.suggested));
      const now = Date.now();
      const free = PANEL_CARDS - Number(this.playing().length > 0) - Number(this.suggesting());
      this.stale.set((statistics?.playthroughs ?? []).filter((game) => game.status === 'Playing' && this.isStale(game, now))
        .sort((a, b) => (b.lastStreamStartedAt ?? '').localeCompare(a.lastStreamStartedAt ?? '')).slice(0, free));
      this.panelLoading.set(false);
    });
  }

  /** A suggested game was put on the shelf: show it there without the loading state. */
  refreshShelf(): void {
    this.optional(this.streamers.getStreamerStatistics(this.id, '30d'), 'statistics').pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((statistics) => { if (statistics) this.statistics.set(statistics); });
  }

  private loadSteps(): void {
    forkJoin({
      links: this.optional(this.streamers.getSocialLinksByTwitchId(this.id), 'social links'),
      status: this.optional(this.settings.getCollectionStatus(), 'collection status'),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(({ links, status }) => this.steps.set([
      { id: 'profile', label: 'owner.stepSocial', hint: 'mine.socialHint', done: !!links?.socialLinks.length },
      { id: 'overlay', label: 'mine.stepOverlay', hint: 'mine.overlayHint', done: !!status?.lastOverlaySeenAt },
      { id: 'playthroughs', label: 'owner.stepPlaythrough', hint: 'mine.playthroughHint', done: false },
    ]));
  }

  /** One block without data must not take the others with it. */
  private optional<T>(request: Observable<T>, what: string): Observable<T | null> {
    return request.pipe(catchError((err) => {
      console.error(`Error loading ${what} for the home page`, err);
      return of(null);
    }));
  }

  private ownPlaythrough(game: PlaythroughStatistics): Playthrough | undefined {
    return this.playthroughs()?.playthroughs.find((item) => item.id === game.playthroughId);
  }

  /** Marked as playing, but neither streamed nor confirmed by the owner for a while. */
  private isStale(game: PlaythroughStatistics, now: number): boolean {
    const own = this.ownPlaythrough(game);
    if (!own) return false;
    const touched = Math.max(Date.parse(own.updatedAt), game.lastStreamStartedAt ? Date.parse(game.lastStreamStartedAt) : 0);
    return now - touched > RECENT_DAYS * DAY_MS;
  }

  answer(game: PlaythroughStatistics, status: PlaythroughStatus, undo = false): void {
    const own = this.ownPlaythrough(game);
    if (!own || this.savingId()) return;
    this.savingId.set(own.id);
    this.answerFailed.set(false);
    // Saving "still playing" again is what marks it as confirmed.
    this.settings.savePlaythrough({
      id: own.id,
      twitchCategoryId: own.twitchCategoryId,
      title: own.title,
      status,
      autoAddNewStreams: own.autoAddNewStreams,
      streamCategoryIds: own.streamCategories.map((segment) => segment.streamCategoryId),
    }).pipe(finalize(() => this.savingId.set(null)), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        const answers = { ...this.answers() };
        if (undo) delete answers[game.playthroughId]; else answers[game.playthroughId] = status;
        this.answers.set(answers);
        this.analytics.trackEvent('playthrough_status_changed', { status: status.toLowerCase(), source: 'home' });
      },
      error: (err) => {
        console.error('Error changing playthrough status', err);
        this.answerFailed.set(true);
      },
    });
  }

  answerLabel(status: PlaythroughStatus): TranslationKey {
    return this.staleAnswers.find((answer) => answer.status === status)!.label;
  }

  // ---- Texts

  hours(value: number): string {
    return this.locale.roughDuration(value * 60);
  }

  /** The label follows the number that is shown. */
  roundHours(value: number): number {
    return Math.floor(value);
  }

  count(noun: 'streams' | 'games' | 'hours', value: number): string {
    return `${this.locale.number(value, 0)} ${this.locale.countLabel(noun, value)}`;
  }

  gameFacts(game: PlaythroughStatistics): string {
    return [this.hours(game.totalHours), game.streamsCount ? this.count('streams', game.streamsCount) : ''].filter(Boolean).join(' · ');
  }

  longDate(value: string): string {
    const sameYear = new Date(value).getUTCFullYear() === new Date().getUTCFullYear();
    return this.locale.startDate(value, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
  }

  durationNote(recap: StreamRecap): string {
    return durationDelta(this.locale, recap);
  }

  chatNote(recap: StreamRecap): string {
    return recap.isLive ? '' : countDelta(this.locale, recap.chatAccounts, recap.averageChatAccounts);
  }

  viewerNames(viewers: RecapViewer[], total: number): string {
    const names = viewers.slice(0, 2).map((viewer) => viewer.displayName).join(', ');
    return total > 2 ? this.locale.t('mine.andMore', { names, count: this.locale.number(total - 2, 0) }) : names;
  }

  missed(viewer: RecapViewer): string {
    return viewer.missedStreams ? this.locale.plural('missedCount', viewer.missedStreams) : '';
  }

  openExample(): void {
    this.analytics.trackEvent('home_example_open', { location: 'button' });
  }

  openStep(step: SetupStep): void {
    this.analytics.trackEvent('owner_step_open', { step: step.id });
  }
}
