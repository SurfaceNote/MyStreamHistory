import { Language, localizedPath } from '../i18n/languages';

/** Link preview images are drawn by the SSR server at `/og/...` (src/preview). */
export const PREVIEW_PREFIX = '/og';
export const PREVIEW_WIDTH = 1200;
export const PREVIEW_HEIGHT = 630;

export interface PreviewData {
  /** Unlocalized path of the page the image describes; '/' for the site itself. */
  path: string;
  /** Playthrough id, or 'none' for the streams outside playthroughs. */
  playthrough?: string;
  /** Changes with the content: Discord and others keep an image for as long as its address stays the same. */
  version?: string;
}

/** Path without an extension on purpose: nginx serves `*.png` from the static files only. */
export function previewPath(preview: PreviewData, language: Language): string {
  const query = new URLSearchParams();
  if (preview.playthrough) query.set('playthrough', preview.playthrough);
  if (preview.version) query.set('v', preview.version);
  const search = query.toString();
  return PREVIEW_PREFIX + localizedPath(preview.path, language).replace(/\/$/, '') + (search ? '?' + search : '');
}
