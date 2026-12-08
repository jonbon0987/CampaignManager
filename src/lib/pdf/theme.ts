// The look of the PDF books: colours, type and the shared styles every
// template draws with. Colours come from the --print-* tokens in index.css
// (the one place colours are defined); react-pdf can't read CSS variables, so
// they're read once per export and passed in.

import { StyleSheet } from '@react-pdf/renderer';

export interface PdfPalette {
  paper: string;
  ink: string;
  ink2: string;
  rule: string;
  accent: string;
  tint: string;
  tint2: string;
}

const TOKENS: Record<keyof PdfPalette, string> = {
  paper: '--print-paper',
  ink: '--print-ink',
  ink2: '--print-ink-2',
  rule: '--print-rule',
  accent: '--print-accent',
  tint: '--print-tint',
  tint2: '--print-tint-2',
};

// Used only when the tokens can't be read (tests): plain names, no new colours.
const FALLBACK: PdfPalette = {
  paper: 'white', ink: 'black', ink2: 'dimgray', rule: 'silver', accent: 'saddlebrown', tint: 'whitesmoke', tint2: 'gainsboro',
};

/** The palette from a token lookup; any token that's missing falls back. */
export function paletteFrom(read: (token: string) => string | null | undefined): PdfPalette {
  const out = { ...FALLBACK };
  for (const key of Object.keys(TOKENS) as (keyof PdfPalette)[]) {
    const v = read(TOKENS[key])?.trim();
    if (v) out[key] = v;
  }
  return out;
}

/** The palette as the running app has it. */
export function documentPalette(): PdfPalette {
  if (typeof document === 'undefined') return { ...FALLBACK };
  const style = getComputedStyle(document.documentElement);
  return paletteFrom(token => style.getPropertyValue(token));
}

/** The palette read from index.css's text (for scripts that run outside the browser). */
export function paletteFromCss(css: string): PdfPalette {
  return paletteFrom(token => new RegExp(`${token}:\\s*([^;]+);`).exec(css)?.[1]);
}

/** Font family names. The app registers EB Garamond under these; without it they fall back to Times. */
export interface PdfFonts { body: string | string[] }

export const SIZE = {
  body: 10.5,
  small: 9,
  micro: 7.5,
  h1: 30,
  h2: 17,
  h3: 13,
  h4: 11.5,
} as const;

/** Page margins in points (72 to the inch). */
export const MARGIN = { top: 62, bottom: 58, x: 58 } as const;

export function makeStyles(p: PdfPalette, fonts: PdfFonts) {
  const caps = { textTransform: 'uppercase' as const, letterSpacing: 1.4, fontSize: SIZE.micro, fontWeight: 600 };
  return StyleSheet.create({
    page: {
      fontFamily: fonts.body, fontSize: SIZE.body, lineHeight: 1.38, color: p.ink, backgroundColor: p.paper,
      paddingTop: MARGIN.top, paddingBottom: MARGIN.bottom, paddingHorizontal: MARGIN.x,
    },

    // Running head and foot
    runHead: {
      position: 'absolute', top: 26, left: MARGIN.x, right: MARGIN.x, flexDirection: 'row', justifyContent: 'space-between',
      borderBottomWidth: 0.5, borderBottomColor: p.rule, paddingBottom: 4, color: p.ink2, ...caps, fontWeight: 400,
    },
    // No line height of its own, and none from the page: react-pdf (4.9) lays
    // a fixed `render` text out again on every page, multiplying its line
    // height by its font size each time, until a part a dozen pages long
    // fails with "unsupported number". An empty value is left as it is.
    runFoot: { position: 'absolute', bottom: 26, left: 0, right: 0, textAlign: 'center', fontSize: SIZE.small, color: p.ink2, lineHeight: '' },

    // Section openers
    eyebrow: { ...caps, color: p.accent, marginBottom: 4 },
    partTitle: { fontSize: SIZE.h1, fontWeight: 600, lineHeight: 1.1, color: p.ink },
    partRule: { marginTop: 8, marginBottom: 6, borderBottomWidth: 1.5, borderBottomColor: p.accent, width: 72 },
    partIntro: { fontStyle: 'italic', color: p.ink2, marginBottom: 14 },

    // Entries
    entry: { marginBottom: 16 },
    entryOpen: { marginTop: 10, marginBottom: 6 },
    entry3: { marginTop: 8, marginBottom: 8 },
    entry4: { marginTop: 4, marginBottom: 8 },
    entryHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 },
    entryHeadText: { flexGrow: 1, flexShrink: 1 },
    h2: { fontSize: SIZE.h2, fontWeight: 600, lineHeight: 1.15, color: p.ink },
    h3: { fontSize: SIZE.h3, fontWeight: 600, lineHeight: 1.2, color: p.ink, marginTop: 4, marginBottom: 2 },
    h4: { fontSize: SIZE.h4, fontWeight: 600, fontStyle: 'italic', lineHeight: 1.2, color: p.ink, marginTop: 2, marginBottom: 2 },
    meta: { fontStyle: 'italic', color: p.ink2, fontSize: SIZE.small + 0.5 },
    divider: { borderBottomWidth: 0.5, borderBottomColor: p.rule, marginTop: 2, marginBottom: 14 },

    // Labelled fields
    field: { marginTop: 6 },
    label: { ...caps, color: p.accent, marginBottom: 2 },
    inlineLabel: { fontWeight: 600, fontStyle: 'italic' },

    // Boxes
    readAloud: {
      marginVertical: 6, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: p.tint,
      borderLeftWidth: 2.5, borderLeftColor: p.accent, fontStyle: 'italic',
    },
    dmBox: { marginTop: 8, paddingVertical: 6, paddingHorizontal: 9, borderWidth: 0.5, borderColor: p.rule, borderStyle: 'dashed' },
    sidebar: { marginVertical: 6, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: p.tint, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: p.accent },
    callout: { marginVertical: 4, paddingVertical: 5, paddingHorizontal: 9, backgroundColor: p.tint, borderLeftWidth: 1.5, borderLeftColor: p.rule },

    // Markdown
    para: { marginBottom: 5 },
    mdH1: { fontSize: SIZE.h3 + 1, fontWeight: 600, marginTop: 6, marginBottom: 3 },
    mdH2: { fontSize: SIZE.h3, fontWeight: 600, marginTop: 5, marginBottom: 3 },
    mdH3: { fontSize: SIZE.h4, fontWeight: 600, marginTop: 4, marginBottom: 2 },
    mdH4: { fontSize: SIZE.body, fontWeight: 600, fontStyle: 'italic', marginTop: 3, marginBottom: 2 },
    listItem: { flexDirection: 'row', marginBottom: 2 },
    bullet: { width: 12, color: p.accent },
    // A zero basis, or a line of text is measured at the full column and runs past the margin by the bullet's width.
    listBody: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
    quote: { marginVertical: 4, paddingLeft: 9, borderLeftWidth: 1.5, borderLeftColor: p.rule, fontStyle: 'italic', color: p.ink2 },
    code: { fontFamily: 'Courier', fontSize: SIZE.small },
    ornament: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 8 },
    ornamentRule: { width: 40, borderBottomWidth: 0.6, borderBottomColor: p.accent },
    ornamentDiamond: { width: 5, height: 5, marginHorizontal: 7, backgroundColor: p.accent, transform: 'rotate(45deg)' },
    hr: { borderBottomWidth: 0.5, borderBottomColor: p.rule, marginVertical: 8 },

    // Tables
    table: { marginVertical: 6, borderTopWidth: 1, borderTopColor: p.accent, borderBottomWidth: 1, borderBottomColor: p.accent },
    tr: { flexDirection: 'row' },
    trAlt: { flexDirection: 'row', backgroundColor: p.tint },
    th: { ...caps, color: p.accent, paddingVertical: 3, paddingHorizontal: 4 },
    td: { paddingVertical: 2.5, paddingHorizontal: 4, fontSize: SIZE.small + 0.5 },

    // Pictures
    portrait: { width: 78, height: 96, objectFit: 'cover', marginLeft: 12, borderWidth: 0.5, borderColor: p.rule },
    figure: { marginVertical: 8, alignItems: 'center' },
    caption: { marginTop: 3, fontSize: SIZE.small, fontStyle: 'italic', color: p.ink2, textAlign: 'center' },

    // Lists of names ("Members: a, b, c")
    facts: { marginTop: 4, fontSize: SIZE.small + 0.5 },
    muted: { color: p.ink2 },
    accent: { color: p.accent },

    // Contents
    tocTitle: { fontSize: SIZE.h1, fontWeight: 600, lineHeight: 1.1 },
    tocRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 5, textDecoration: 'none', color: p.ink },
    tocSub: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 3, marginLeft: 16, textDecoration: 'none', color: p.ink2, fontSize: SIZE.small + 0.5 },
    tocLeader: { flexGrow: 1, marginHorizontal: 4, marginBottom: 3, borderBottomWidth: 0.75, borderBottomColor: p.rule, borderBottomStyle: 'dotted' },
    tocNum: { minWidth: 18, textAlign: 'right' },

    // Cover
    coverFrame: {
      position: 'absolute', top: 30, bottom: 30, left: 30, right: 30, borderWidth: 0.75, borderColor: p.accent,
    },
    coverFrameInner: {
      position: 'absolute', top: 35, bottom: 35, left: 35, right: 35, borderWidth: 0.4, borderColor: p.accent,
    },
    coverBody: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 30 },
    coverEyebrow: { ...caps, fontSize: SIZE.small, letterSpacing: 3, color: p.accent, marginBottom: 14 },
    coverTitle: { fontSize: 40, fontWeight: 600, lineHeight: 1.1, textAlign: 'center', color: p.ink },
    coverRule: { marginVertical: 18 },
    coverSub: { fontSize: 13, fontStyle: 'italic', textAlign: 'center', color: p.ink2, marginBottom: 4 },
    coverBlurb: { marginTop: 22, maxWidth: 380, textAlign: 'center', color: p.ink2, fontSize: SIZE.body },
    coverFoot: { ...caps, fontWeight: 400, textAlign: 'center', color: p.ink2, marginBottom: 20 },

    // Stat blocks
    stat: { marginVertical: 8, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: p.tint, borderTopWidth: 2, borderBottomWidth: 2, borderColor: p.accent },
    statName: { fontSize: SIZE.h3 + 1, fontWeight: 600, lineHeight: 1.2, color: p.accent, letterSpacing: 0.4 },
    statType: { fontStyle: 'italic', fontSize: SIZE.small + 0.5, lineHeight: 1.3, marginTop: 1, marginBottom: 2 },
    statRule: { borderBottomWidth: 1.25, borderBottomColor: p.accent, marginVertical: 4 },
    statLine: { fontSize: SIZE.small + 0.5, marginBottom: 1 },
    statLabel: { fontWeight: 600, color: p.accent },
    statSection: { fontSize: SIZE.h4, fontWeight: 600, color: p.accent, letterSpacing: 0.3, marginTop: 5, paddingBottom: 1, borderBottomWidth: 0.6, borderBottomColor: p.accent, marginBottom: 3 },
    abilities: { flexDirection: 'row', justifyContent: 'space-around', marginVertical: 2 },
    ability: { alignItems: 'center', width: 52 },
    abilityName: { fontWeight: 600, fontSize: SIZE.small, color: p.accent },
    abilityScore: { fontSize: SIZE.small + 0.5 },

    // Clocks
    clockRow: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
    clockBox: { width: 9, height: 9, marginRight: 2.5, borderWidth: 0.75, borderColor: p.accent },
    clockFilled: { width: 9, height: 9, marginRight: 2.5, borderWidth: 0.75, borderColor: p.accent, backgroundColor: p.accent },
  });
}

export type PdfStyles = ReturnType<typeof makeStyles>;
