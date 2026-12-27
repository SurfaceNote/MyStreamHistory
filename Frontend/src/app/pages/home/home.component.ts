import { LanguageFlagComponent } from '../../components/language-flag/language-flag.component';
import { SeoService } from '../../service/seo.service';
import { ResponseStatusService } from '../../core/api/response-status.service';
import { LocaleService } from '../../i18n/locale.service';
import { TranslatePipe, LocalPathPipe } from '../../i18n/translate.pipe';
import { afterNextRender, ChangeDetectorRef, Component, inject, NgZone, OnDestroy, OnInit, PLATFORM_ID } from '@angular/core';
import { StreamerListType } from '../../enums/streamer-list-type.enum';
import { AuthService } from '../../auth/auth.service';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Subscription, timer, exhaustMap, catchError, EMPTY, concatMap, defer, filter, forkJoin, from, map, take } from 'rxjs';
import { Router, RouterLink } from '@angular/router';
import { LoginComponentComponent } from '../../components/buttons/login-component/login-component.component';
import { StreamerService } from '../../service/streamer.service';
import { StreamerShortDTO } from '../../models/streamer-short.dto';
import { FormsModule } from '@angular/forms';
import { CategoryStatistics } from '../../models/category-statistics.model';
import { ViewerStats } from '../../models/viewer-stats.model';
import { GameArtComponent } from '../../components/game-art/game-art.component';
import { ViewerLevelBadgeComponent } from '../../components/viewer-level-badge/viewer-level-badge.component';
import { OwnerIntroComponent } from './owner-intro/owner-intro.component';
import { AnalyticsService } from '../../service/analytics.service';

const SEARCH_TRACK_DELAY_MS = 1500;
/** Channels tried, most recently active first, until one has enough history to serve as the example. */
const EXAMPLE_CANDIDATES = 12;
const EXAMPLE_ITEMS = 3;
const EXAMPLE_MIN_STREAMS = 5;

/** A real profile in short, shown in the banner. */
interface ProfileExample {
  streamer: StreamerShortDTO;
  hours: number;
  streams: number;
  gamesCount: number;
  games: CategoryStatistics[];
  viewers: ViewerStats[];
}

@Component({
  selector: 'app-home',
  imports: [LanguageFlagComponent, TranslatePipe, LocalPathPipe, CommonModule, FormsModule, RouterLink, LoginComponentComponent, GameArtComponent, ViewerLevelBadgeComponent, OwnerIntroComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent implements OnInit, OnDestroy {
  private readonly seo = inject(SeoService);
  private readonly responseStatus = inject(ResponseStatusService);
  readonly locale = inject(LocaleService);
  StreamerListType = StreamerListType;

  private authService = inject(AuthService);
  private streamerService = inject(StreamerService);
  private platformId = inject(PLATFORM_ID);
  private changeDetector = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  
  isLoggedIn: boolean = false;
  authReady = false;
  twitchId: string = '';
  
  streamers: StreamerShortDTO[] = [];
  liveStreamerIds = new Set<number>();
  streamersLoadFailed = false;
  showingRecentStreamers = false;
  isLoadingStreamers: boolean = true;
  searchQuery = '';
  liveOnly = false;
  sort: 'activity' | 'name' = 'activity';
  example: ProfileExample | null = null;
  exampleLoading = true;
  private exampleRequested = false;
  private liveStatusSubscription?: Subscription;
  private analytics = inject(AnalyticsService);
  private searchTimer?: ReturnType<typeof setTimeout>;
  private lastTrackedSearch = '';

  get filteredStreamers(): StreamerShortDTO[] {
    const query = this.searchQuery.trim().toLocaleLowerCase();
    return this.sorted(this.streamers
      .filter(streamer => (!this.liveOnly || this.liveStreamerIds.has(streamer.twitchId)) &&
        streamer.displayName.toLocaleLowerCase().includes(query)), this.sort);
  }

  /** Until the example is ready (or when there is none) the button leads to the most recently active channel. */
  get exampleId(): number | undefined {
    return this.example?.streamer.twitchId ?? this.sorted(this.streamers, 'activity')[0]?.twitchId;
  }

  get ownStreamer(): StreamerShortDTO | undefined {
    return this.streamers.find(streamer => String(streamer.twitchId) === this.twitchId);
  }

  trackExample(location: 'button' | 'card'): void {
    this.analytics.trackEvent('home_example_open', { location });
  }

  /** Live channels first; returns a new array. */
  private sorted(streamers: StreamerShortDTO[], by: 'activity' | 'name'): StreamerShortDTO[] {
    return [...streamers].sort((a, b) =>
      Number(this.liveStreamerIds.has(b.twitchId)) - Number(this.liveStreamerIds.has(a.twitchId)) ||
      (by === 'activity' ? (b.lastStreamAt ?? '').localeCompare(a.lastStreamAt ?? '') : 0) ||
      a.displayName.localeCompare(b.displayName));
  }

  /** Date of the last stream; live channels already say so. */
  lastStreamDate(streamer: StreamerShortDTO): string {
    return streamer.lastStreamAt && !this.liveStreamerIds.has(streamer.twitchId) ? this.locale.startDate(streamer.lastStreamAt) : '';
  }

  resetFilters(): void {
    this.searchQuery = '';
    this.liveOnly = false;
    clearTimeout(this.searchTimer);
  }

  /** The search is reported once typing pauses: whether something was found, never the text itself. */
  searchChanged(value: string): void {
    this.searchQuery = value;
    clearTimeout(this.searchTimer);
    const query = value.trim().toLocaleLowerCase();
    if (!query) { this.lastTrackedSearch = ''; return; }
    this.searchTimer = setTimeout(() => {
      if (query === this.lastTrackedSearch) return;
      this.lastTrackedSearch = query;
      this.analytics.trackEvent('streamer_search', { outcome: this.filteredStreamers.length ? 'found' : 'empty' });
    }, SEARCH_TRACK_DELAY_MS);
  }

  setLiveOnly(liveOnly: boolean): void {
    if (this.liveOnly === liveOnly) return;
    this.liveOnly = liveOnly;
    this.analytics.trackEvent('streamer_filter_select', { filter: liveOnly ? 'live' : 'all' });
  }

  retryStreamers(): void {
    if (!this.isLoadingStreamers) this.loadStreamers();
  }
  
  private subscriptions: Subscription = new Subscription();

  constructor() {
    // Keep the initial browser view identical to SSR until hydration has finished.
    afterNextRender(() => this.initializeAuth());
    // A search typed on the "page not found" page.
    const search: unknown = inject(Router).getCurrentNavigation()?.extras.state?.['streamerSearch'];
    if (typeof search === 'string') this.searchQuery = search;
  }

  ngOnInit(): void {
    this.loadStreamers();
  }

  private initializeAuth(): void {
    this.subscriptions.add(
      this.authService.getAccessTokenObservable().subscribe(token => {
        this.isLoggedIn = !!token;
        this.authReady = true;
        if (this.isLoggedIn) {
          this.twitchId = this.authService.getTwitchIdFromToken() || '';
        } else {
          this.twitchId = '';
          this.loadExample();
        }
        this.changeDetector.markForCheck();
      })
    );
    this.changeDetector.detectChanges();
  }

  private loadStreamers(): void {
    this.isLoadingStreamers = true;
    this.streamersLoadFailed = false;
    this.showingRecentStreamers = false;
    this.subscriptions.add(
      this.streamerService.getAllStreamers().pipe(
        catchError(() => {
          // Older API deployments do not expose the full directory yet.
          this.showingRecentStreamers = true;
          return this.streamerService.getStreamers(StreamerListType.NewStreamers);
        })
      ).subscribe({
        next: (streamers) => {
          this.responseStatus.reset();
          this.seo.update({ title: this.locale.t('seo.homeTitle'), description: this.locale.t('seo.homeDescription') });
          this.updateStreamers(streamers);
          this.watchLiveStatus();
          this.isLoadingStreamers = false;
          this.loadExample();
          this.changeDetector.markForCheck();
        },
        error: (error) => {
          this.responseStatus.fail({ status: 502 });
          this.streamersLoadFailed = true;
          this.showingRecentStreamers = false;
          console.error('Error loading streamers:', error);
          this.isLoadingStreamers = false;
          this.streamers = [];
          this.exampleLoading = false;
          this.changeDetector.markForCheck();
        }
      })
    );
  }

  /** Only for guests and in the browser: the page does not wait for it on the server and works without it. */
  private loadExample(): void {
    if (this.exampleRequested || !this.authReady || this.isLoggedIn || this.isLoadingStreamers || this.streamersLoadFailed || !isPlatformBrowser(this.platformId)) return;
    this.exampleRequested = this.exampleLoading = true;
    this.subscriptions.add(from(this.sorted(this.streamers, 'activity').slice(0, EXAMPLE_CANDIDATES)).pipe(
      concatMap(streamer => defer(() => forkJoin({
        statistics: this.streamerService.getStreamerStatistics(streamer.twitchId),
        viewers: this.streamerService.getTopViewers(streamer.twitchId, EXAMPLE_ITEMS)
      })).pipe(
        map(({ statistics, viewers }): ProfileExample => ({
          streamer,
          hours: Math.floor(statistics.totalStreamedHours),
          streams: statistics.totalStreamsCount,
          gamesCount: statistics.totalUniqueGamesCount,
          // Just Chatting and other categories without a game have no IGDB id.
          games: statistics.categories.filter(category => category.igdbId)
            .sort((a, b) => b.totalHours - a.totalHours).slice(0, EXAMPLE_ITEMS),
          viewers: viewers.filter(viewer => viewer.viewer).slice(0, EXAMPLE_ITEMS)
        })),
        catchError(() => EMPTY)
      )),
      filter(example => example.streams >= EXAMPLE_MIN_STREAMS && example.games.length === EXAMPLE_ITEMS && example.viewers.length === EXAMPLE_ITEMS),
      take(1)
    ).subscribe({
      next: example => { this.example = example; this.changeDetector.markForCheck(); },
      complete: () => { this.exampleLoading = false; this.changeDetector.markForCheck(); }
    }));
  }

  private watchLiveStatus(): void {
    if (!isPlatformBrowser(this.platformId)) return;

    this.liveStatusSubscription?.unsubscribe();
    // Inside the Angular zone an endless timer never lets the application become stable. Hydration then
    // keeps recording clicks and replays them after leaving the page, which navigates a second time.
    this.liveStatusSubscription = this.zone.runOutsideAngular(() => timer(60000, 60000).pipe(
      exhaustMap(() => this.streamerService.getAllStreamers().pipe(
        // Keep the last successful snapshot and retry on the next tick.
        catchError(() => EMPTY)
      ))
    ).subscribe(streamers => this.zone.run(() => {
      this.updateStreamers(streamers);
      this.showingRecentStreamers = false;
    })));
    this.subscriptions.add(this.liveStatusSubscription);
  }

  private updateStreamers(streamers: StreamerShortDTO[]): void {
    this.streamers = streamers;
    this.liveStreamerIds = new Set(
      streamers.filter(streamer => streamer.isLive).map(streamer => streamer.twitchId)
    );
    this.changeDetector.markForCheck();
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
    this.subscriptions.unsubscribe();
  }
}
