import { Routes } from '@angular/router';
import { CallbackComponent } from './components/callback/callback.component';
import { StreamerProfileComponent } from './pages/streamer-profile/streamer-profile.component';
import { StreamDetailComponent } from './pages/stream-detail/stream-detail.component';
import { SettingsComponent } from './pages/settings/settings.component';
import { authGuard } from './auth/auth.guard';
import { ViewerStatsComponent } from './pages/viewer-stats/viewer-stats.component';
import { TopViewersOverlayComponent } from './pages/top-viewers-overlay/top-viewers-overlay.component';



export const routes: Routes = [
    { path: 'admin', children: [{ path: '**', loadComponent: () => import('./pages/admin-redirect.component').then(m => m.AdminRedirectComponent) }] },
    { path: 'analytics/community', loadComponent: () => import('./features/community/community.component').then(m => m.CommunityComponent), canActivate: [authGuard], data: { seo: { title: 'Community — MyStreamHistory', description: 'Your channel community analytics.', noIndex: true } } },
    { path: 'callback', component: CallbackComponent, data: { seo: { title: 'Signing in — MyStreamHistory', description: 'Completing Twitch sign-in.', noIndex: true } } },
    { path: 'overlay/top-viewers/:twitchId', component: TopViewersOverlayComponent, data: { seo: { title: 'Top Viewers Overlay — MyStreamHistory', description: 'OBS top viewers overlay.', noIndex: true } } },
    { path: 'overlay/:token', component: TopViewersOverlayComponent, data: { seo: { title: 'Top Viewers Overlay — MyStreamHistory', description: 'OBS top viewers overlay.', noIndex: true } } },
    { path: 'settings', component: SettingsComponent, canActivate: [authGuard], data: { seo: { title: 'Settings — MyStreamHistory', description: 'Manage your MyStreamHistory profile and preferences.', noIndex: true } } },
];
const publicRoutes: Routes = [
    { path: 'profile/:twitchId/viewer/:viewerTwitchId', component: ViewerStatsComponent, data: { seo: { title: 'Viewer Statistics — MyStreamHistory', description: 'Detailed Twitch viewer activity and watch statistics.', noIndex: true } } },
    { path: 'profile/:twitchId/game/:gameId', loadComponent: () => import('./pages/streamer-game/streamer-game.component').then(m => m.StreamerGameComponent) },
    { path: 'profile/:twitchId', component: StreamerProfileComponent, data: { seo: { title: 'Streamer Profile — MyStreamHistory', description: 'Twitch streamer history, games, audience and channel performance.', type: 'profile' } } },
    { path: 'stream/:streamId', component: StreamDetailComponent, data: { seo: { title: 'Stream Details — MyStreamHistory', description: 'Stream timeline, categories and audience statistics.', type: 'article' } } },
    { path: 'games', loadComponent: () => import('./pages/games/games-catalog.component').then(m => m.GamesCatalogComponent), data: { seo: { title: 'Games — MyStreamHistory', description: 'Games streamed by MyStreamHistory streamers.' } } },
    { path: 'game/:gameId', loadComponent: () => import('./pages/game/game-page.component').then(m => m.GamePageComponent), data: { seo: { title: 'Game — MyStreamHistory', description: 'Who streamed the game, in which language, and how their playthroughs ended.' } } },
    { path: 'privacy', loadComponent: () => import('./pages/privacy.component').then(m => m.PrivacyComponent) },
    { path: 'news', loadComponent: () => import('./features/content/public-content.component').then(m => m.PublicContentComponent), data: { type: 'news', seo: { title: 'News — MyStreamHistory', description: 'Streaming news and updates.' } } },
    { path: 'reviews', loadComponent: () => import('./features/content/public-content.component').then(m => m.PublicContentComponent), data: { type: 'review', seo: { title: 'Reviews — MyStreamHistory', description: 'Streaming reviews and impressions.' } } },
    { path: 'news/:slug', loadComponent: () => import('./features/content/article-page.component').then(m => m.ArticlePageComponent), data: { type: 'news' } },
    { path: 'reviews/:slug', loadComponent: () => import('./features/content/article-page.component').then(m => m.ArticlePageComponent), data: { type: 'review' } },
    {
        // UrlTree preserves the empty segment in '/ru/'; consume it before the lazy home route.
        matcher: segments => segments.length === 0 || (segments.length === 1 && segments[0].path === '')
          ? { consumed: segments } : null,
        loadChildren: () => import('./pages/home/home.module').then(m => m.HomeModule)
    }
];
routes.push(
  ...['ru', 'cs', 'de', 'es'].map(language => ({ path: language, children: publicRoutes })),
  { path: '', children: publicRoutes },
  { path: '**', loadComponent: () => import('./pages/not-found.component').then(module => module.NotFoundComponent) }
);
