import { Pipe, PipeTransform, inject } from '@angular/core';
import { LocaleService } from '../../i18n/locale.service';
import { gameIdFromSegment, gamePath, streamerGamePath } from './game-path';

/**
 * Localized link to a game page: `[routerLink]="game.twitchId | gamePath: game.name"`.
 * With a streamer id it leads to that streamer's streams of the game: `game.twitchId | gamePath: game.name : twitchId`.
 * Null for an id that is not a Twitch category id, which leaves the link without a target.
 */
@Pipe({ name: 'gamePath' })
export class GamePathPipe implements PipeTransform {
  private readonly locale = inject(LocaleService);

  transform(twitchId: string | null | undefined, name: string, streamerId?: string | number): string | null {
    if (!twitchId || gameIdFromSegment(twitchId) !== twitchId) return null;
    return this.locale.path(streamerId ? streamerGamePath(streamerId, twitchId, name) : gamePath(twitchId, name));
  }
}
