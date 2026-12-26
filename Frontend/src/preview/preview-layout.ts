import { PreviewCard } from './preview-data';

/** Element tree understood by satori (the React element shape, without React). */
export interface PreviewElement { type: string; props: Record<string, unknown>; }
type Child = PreviewElement | string | null | undefined | false;

const box = (style: Record<string, unknown>, ...children: Child[]): PreviewElement =>
  ({ type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: children.filter(child => child) } });
/** Text cut with an ellipsis after `lines` lines. */
const text = (value: string, lines: number, style: Record<string, unknown>): PreviewElement =>
  ({ type: 'div', props: { style: { display: 'block', lineClamp: lines, wordBreak: 'break-word', ...style }, children: value } });
const image = (src: string, width: number, height: number, style: Record<string, unknown> = {}): PreviewElement =>
  ({ type: 'img', props: { src, width, height, style: { objectFit: 'cover', ...style } } });

const tones = {
  live: { color: '#ffffff', border: '#e5484d', background: '#e5484d' },
  Playing: { color: '#a3baff', border: '#4567a3', background: '#1c2d53' },
  Completed: { color: '#8ecdb1', border: '#3e6054', background: '#17352b' },
  Planned: { color: '#c3cde2', border: '#414e69', background: '#19243a' },
  Dropped: { color: '#cfac9c', border: '#665149', background: '#2c2220' }
} as const;

function initial(name: string): string {
  return ([...name][0] ?? '').toUpperCase();
}

function avatar(name: string, src: string | undefined, size: number): PreviewElement {
  const round = { borderRadius: size / 2, flexShrink: 0 };
  return src ? image(src, size, size, round)
    : box({ ...round, width: size, height: size, alignItems: 'center', justifyContent: 'center', background: '#1c2d53', color: '#a3baff', fontSize: size * .45, fontWeight: 700 }, initial(name));
}

function boxArt(name: string, src: string | undefined, width: number): PreviewElement {
  const height = Math.round(width * 4 / 3);
  const frame = { borderRadius: 18, flexShrink: 0, boxShadow: '0 18px 40px rgba(0,0,0,.45)' };
  return src ? image(src, width, height, frame)
    : box({ ...frame, width, height, padding: 20, alignItems: 'center', justifyContent: 'center', background: '#1c2d53', color: '#a3baff' },
      text(name, 4, { fontSize: width / 9, fontWeight: 700, textAlign: 'center' }));
}

/** `images` holds the pictures that could be loaded, by their address. */
export function previewLayout(card: PreviewCard, logo: string, images: ReadonlyMap<string, string>): PreviewElement {
  const src = (url: string | null | undefined) => url ? images.get(url) : undefined;
  const single = card.art.length === 1;
  // The profile's title is the person, so the picture goes next to it instead of a separate line.
  const isProfile = card.person?.name === card.title;
  const length = card.title.length;
  // Next to several box arts the title is the date of a stream, which has to fit on one line.
  const titleSize = card.art.length > 1 ? (length > 18 ? 40 : 54) : length > 44 ? 46 : length > 22 ? 54 : 68;
  const artWidth = single ? 330 : card.art.length === 2 ? 215 : 165;
  return box({
    width: '100%', height: '100%', padding: '52px 60px', justifyContent: 'space-between', color: '#f7f7f7', fontFamily: 'Inter', fontWeight: 500,
    backgroundColor: '#080d18', backgroundImage: 'linear-gradient(125deg, #16264f 0%, #0b1222 48%, #241a49 100%)'
  },
    box({ flexDirection: 'column', justifyContent: 'space-between', flexGrow: 1, flexBasis: 0, minWidth: 0, paddingRight: card.art.length ? 48 : 0 },
      box({ alignItems: 'center', fontSize: 28, color: '#c0cbe0' }, image(logo, 48, 48, { marginRight: 16 }), 'MyStreamHistory'),
      box({ flexDirection: 'column' },
        card.person && !isProfile && box({ alignItems: 'center', marginBottom: 22 },
          avatar(card.person.name, src(card.person.avatarUrl), 60),
          text(card.person.name, 1, { marginLeft: 18, fontSize: 32, color: '#e2e8f4', flexShrink: 1 })),
        box({ alignItems: 'center' },
          card.person && isProfile && box({ marginRight: 28, flexShrink: 0 }, avatar(card.person.name, src(card.person.avatarUrl), 132)),
          text(card.title, isProfile ? 2 : 3, { fontSize: isProfile ? (card.title.length > 14 ? 44 : 56) : titleSize, fontWeight: 700, lineHeight: 1.14, letterSpacing: -1, flexShrink: 1 })),
        card.text && text(card.text, 3, { marginTop: 20, fontSize: 28, lineHeight: 1.4, color: '#a5b3ce' }),
        card.badge && box({ marginTop: 24 }, box({
          padding: '8px 20px', borderRadius: 12, fontSize: 26, fontWeight: 700, color: tones[card.badge.tone].color,
          border: '2px solid ' + tones[card.badge.tone].border, background: tones[card.badge.tone].background
        }, card.badge.label))),
      card.stats.length ? box({},
        ...card.stats.map(stat => box({ flexDirection: 'column', marginRight: 40, flexShrink: 1 },
          box({ fontSize: 46, fontWeight: 700, letterSpacing: -1, whiteSpace: 'nowrap' }, stat.value),
          text(stat.label, 2, { marginTop: 2, fontSize: 24, color: '#a5b3ce' }))))
        : box({ fontSize: 28, color: '#a3baff' }, 'mystreamhistory.com')),
    card.art.length > 0 && box({ alignItems: 'center', flexShrink: 0 },
      ...card.art.map((item, index) => box({ marginLeft: index ? 16 : 0 }, boxArt(item.name, src(item.url), artWidth))))
  );
}
