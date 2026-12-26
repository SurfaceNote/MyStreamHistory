import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Request, RequestHandler } from 'express';
import type { Font, SatoriNode } from 'satori';
import { PREVIEW_HEIGHT, PREVIEW_WIDTH } from '../app/service/preview-path';
import { PreviewApi, PreviewCard, PreviewNotFound, previewCard, previewTarget } from './preview-data';
import { previewLayout } from './preview-layout';

const CACHE_SIZE = 100;
const CACHE_MS = 10 * 60_000;
const MAX_ACTIVE = 2;
const MAX_WAITING = 30;
const API_TIMEOUT_MS = 8000;
const PICTURE_TIMEOUT_MS = 3000;
const MAX_PICTURE_BYTES = 2 * 1024 * 1024;
/** Avatars and box arts; nothing else is downloaded, whatever address the API returns. */
const PICTURE_HOST = 'static-cdn.jtvnw.net';

class PreviewBusy extends Error {}

/** Characters the bundled fonts can draw. Emoji and other scripts would come out as empty boxes. */
const UNSUPPORTED = /[^\u0020-\u007e\u00a0-\u017f\u0400-\u045f\u0490\u0491\u2013\u2014\u2018-\u201e\u2022\u2026\u20ac\u2116\u2122]+/gu;
/** Non-breaking spaces stay: they hold dates and numbers together. */
function printable(value: string): string {
  return value.normalize('NFC').replace(/\u202f/g, '\u00a0').replace(/[^\S\u00a0]+/g, ' ').replace(UNSUPPORTED, ' ').replace(/ {2,}/g, ' ').trim();
}
function printableCard(card: PreviewCard): PreviewCard {
  return {
    ...card,
    title: printable(card.title) || 'MyStreamHistory',
    text: card.text && printable(card.text),
    person: card.person && { ...card.person, name: printable(card.person.name) || 'Twitch' },
    stats: card.stats.map(stat => ({ value: printable(stat.value), label: printable(stat.label) })),
    art: card.art.map(item => ({ ...item, name: printable(item.name) }))
  };
}

async function loadFonts(): Promise<Font[]> {
  const require = createRequire(import.meta.url);
  return Promise.all(([500, 700] as const).flatMap(weight => ['latin', 'latin-ext', 'cyrillic'].map(async subset => ({
    // Subsets need different names: satori looks for a missing glyph in the other families.
    name: subset === 'latin' ? 'Inter' : 'Inter ' + subset, weight, style: 'normal' as const,
    data: await readFile(require.resolve(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff`))
  }))));
}

function pictureType(data: Buffer): string | null {
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  return data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'image/jpeg' : null;
}

/** Data URL of a Twitch picture; null when it cannot be used, and the card is drawn without it. */
async function loadPicture(address: string): Promise<string | null> {
  try {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.hostname !== PICTURE_HOST) return null;
    const response = await fetch(url, { signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS) });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_PICTURE_BYTES) return null;
    const data = Buffer.from(await response.arrayBuffer());
    const type = data.length <= MAX_PICTURE_BYTES ? pictureType(data) : null;
    return type && `data:${type};base64,${data.toString('base64')}`;
  } catch { return null; }
}

/** Serves `/og/<page path>`: a PNG with the main numbers of the page, for link previews in chats and social networks. */
export function previewImages(apiBase: string, publicFolder: string): RequestHandler {
  const cache = new Map<string, { expires: number; image: Promise<Buffer> }>();
  const waiting: (() => void)[] = [];
  let active = 0;
  let assets: Promise<{ fonts: Font[]; logo: string }> | undefined;

  const api: PreviewApi = async <T>(path: string) => {
    const response = await fetch(apiBase.replace(/\/$/, '') + path, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    // Profiles and streams that do not exist are answered with 422.
    if (response.status === 404 || response.status === 422) throw new PreviewNotFound(path);
    if (!response.ok) throw new Error(`API ${response.status}`);
    const body = await response.json() as { success: boolean; data: T };
    if (!body.success) throw new Error('API success = false');
    return body.data;
  };

  const loadAssets = () => assets ??= Promise.all([loadFonts(), readFile(join(publicFolder, 'logo.png'))])
    .then(([fonts, logo]) => ({ fonts, logo: 'data:image/png;base64,' + logo.toString('base64') }))
    .catch(error => { assets = undefined; throw error; });

  async function draw(load: () => Promise<PreviewCard>): Promise<Buffer> {
    if (active >= MAX_ACTIVE) {
      if (waiting.length >= MAX_WAITING) throw new PreviewBusy();
      // The finished drawing hands its place over, so `active` does not change.
      await new Promise<void>(resolve => waiting.push(resolve));
    } else active++;
    try {
      const card = printableCard(await load());
      const addresses = [...new Set([card.person?.avatarUrl, ...card.art.map(item => item.url)].filter(url => !!url) as string[])];
      const [{ fonts, logo }, pictures, { default: satori }, { renderAsync }] = await Promise.all([
        loadAssets(), Promise.all(addresses.map(loadPicture)), import('satori'), import('@resvg/resvg-js')
      ]);
      const images = new Map(addresses.flatMap((url, index) => pictures[index] ? [[url, pictures[index]] as const] : []));
      const svg = await satori(previewLayout(card, logo, images) as unknown as SatoriNode, { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, fonts });
      // Text is already outlines: no system fonts are needed. Rendering runs outside the event loop.
      return (await renderAsync(svg, { font: { loadSystemFonts: false } })).asPng();
    } finally {
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  }

  function cached(key: string, load: () => Promise<PreviewCard>): Promise<Buffer> {
    const found = cache.get(key);
    if (found && found.expires > Date.now()) return found.image;
    cache.delete(key);
    const image = draw(load);
    cache.set(key, { expires: Date.now() + CACHE_MS, image });
    image.catch(() => { if (cache.get(key)?.image === image) cache.delete(key); });
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
    return image;
  }

  const parameter = (req: Request, name: string, format: RegExp): string | null => {
    const value = req.query[name];
    return typeof value === 'string' && format.test(value) ? value : null;
  };

  return async (req, res) => {
    const found = previewTarget(req.path);
    if (!found) { res.sendStatus(404); return; }
    const { target, language } = found;
    const playthrough = target.kind === 'streamerGame' ? parameter(req, 'playthrough', /^(none|[\da-f-]{36})$/i) : null;
    const version = target.kind === 'site' ? null : parameter(req, 'v', /^[\w-]{1,40}$/);
    const started = performance.now();
    try {
      const image = await cached(JSON.stringify([target, language, playthrough, version]), () => previewCard(target, language, playthrough, api));
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.type('png').send(image);
    } catch (error) {
      const status = error instanceof PreviewNotFound ? 404 : 503;
      res.setHeader('Cache-Control', 'no-store');
      res.sendStatus(status);
      if (status !== 404) console.error(JSON.stringify({ event: 'ssr.preview', kind: target.kind, language, status,
        durationMs: Math.round(performance.now() - started), error: error instanceof PreviewBusy ? 'busy' : String(error) }));
    }
  };
}
