import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { GameArtComponent } from '../../components/game-art/game-art.component';
import { ResponseStatusService } from '../../core/api/response-status.service';
import { LocaleService } from '../../i18n/locale.service';
import { LocalPathPipe, TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationKey } from '../../i18n/translations';
import { StreamerGame } from '../../models/game.model';
import { PlaythroughStatus } from '../../models/playthrough.model';
import { AnalyticsService } from '../../service/analytics.service';
import { GameService } from '../../service/game.service';
import { SeoService } from '../../service/seo.service';
import { gameIdFromSegment, gameSourceFromState, streamerGamePath } from '../game/game-path';
import { GamePathPipe } from '../game/game-path.pipe';

const PAGE_SIZE = 30;

/** Every stream one streamer played one game on. Game links on a streamer's profile lead here. */
@Component({
  selector: 'app-streamer-game',
  imports: [TranslatePipe, LocalPathPipe, GamePathPipe, RouterLink, GameArtComponent],
  templateUrl: './streamer-game.component.html',
  styleUrl: './streamer-game.component.scss'
})
export class StreamerGameComponent implements OnInit, OnDestroy {
  readonly locale = inject(LocaleService);
  private readonly games = inject(GameService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);
  private readonly responseStatus = inject(ResponseStatusService);
  private readonly analytics = inject(AnalyticsService);

  streamerId = '';
  data: StreamerGame | null = null;
  isLoading = false;
  error: 'notFound' | 'failed' | null = null;
  visibleCount = PAGE_SIZE;
  private routeSub?: Subscription;
  private dataSub?: Subscription;

  readonly statusLabels: Record<PlaythroughStatus, TranslationKey> = {
    Playing: 'ui.playing', Completed: 'ui.completed', Planned: 'ui.planned', Dropped: 'ui.dropped'
  };

  ngOnInit(): void {
    this.routeSub = this.route.paramMap.subscribe(params => {
      const segment = params.get('gameId') ?? '';
      const gameId = gameIdFromSegment(segment);
      const streamerId = params.get('twitchId') ?? '';
      // A slug fix only changes the URL: keep the loaded data.
      if (this.data && this.streamerId === streamerId && this.data.summary.twitchId === gameId) return;
      this.streamerId = streamerId;
      if (!gameId || !/^\d{1,10}$/.test(streamerId)) this.showError('notFound', { status: 404 });
      else this.load(streamerId, gameId, segment);
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.dataSub?.unsubscribe();
  }

  private load(streamerId: string, gameId: string, segment: string): void {
    const navigation = this.router.getCurrentNavigation() ?? this.router.lastSuccessfulNavigation;
    const source = gameSourceFromState(navigation?.extras.state);
    this.isLoading = true;
    this.error = null;
    this.data = null;
    this.visibleCount = PAGE_SIZE;
    this.dataSub?.unsubscribe();
    this.dataSub = this.games.getStreamerGame(streamerId, gameId).subscribe({
      next: data => {
        this.responseStatus.reset();
        this.data = data;
        this.isLoading = false;
        this.analytics.trackEvent('streamer_game_open', { source, is_game: data.summary.isGame, streams: data.streams.length });
        const canonical = streamerGamePath(streamerId, data.summary.twitchId, data.summary.name);
        if (canonical.endsWith('/' + segment)) this.updateSeo(data);
        else void this.router.navigateByUrl(this.locale.path(canonical), { replaceUrl: true }).then(() => this.updateSeo(data));
      },
      error: err => this.showError(err?.status === 404 ? 'notFound' : 'failed', err)
    });
  }

  private showError(kind: 'notFound' | 'failed', err: { status?: number }): void {
    this.isLoading = false;
    this.data = null;
    this.error = kind;
    this.responseStatus.fail(err);
    this.seo.update({
      title: this.locale.t(kind === 'notFound' ? 'error.notFound' : 'error.unavailable'),
      description: this.locale.t(kind === 'notFound' ? 'streamerGame.notFound' : 'error.unavailable'),
      noIndex: true
    });
  }

  private updateSeo({ summary, streamer }: StreamerGame): void {
    const params = { name: streamer.streamerDisplayName, game: summary.name };
    this.seo.update({
      title: this.locale.t('streamerGame.title', params) + ' — MyStreamHistory',
      description: this.locale.t('seo.streamerGameDescription', params),
      image: summary.boxArtUrl.replace('{width}', '288').replace('{height}', '384'),
      // One streamer's list of streams is too thin for a search result; the profile and the game page are indexed.
      noIndex: true
    });
  }

  get visibleStreams() { return this.data?.streams.slice(0, this.visibleCount) ?? []; }
  showMore(): void { this.visibleCount += PAGE_SIZE; }
}
