// EB Garamond for the PDF books, the app's own serif. Registered once, from
// font files the caller locates: the app passes Vite asset URLs
// (fontFiles.ts); scripts pass paths on disk.

import { Font } from '@react-pdf/renderer';
import type { PdfFonts } from './theme';

export type FontWeight = 400 | 600;
export type FontStyle = 'normal' | 'italic';
export type FontSubset = 'latin' | 'latin-ext';

/** Where each face of the font is: the URL or path of its .woff. */
export type FontSource = (subset: FontSubset, weight: FontWeight, style: FontStyle) => string;

const FAMILY: Record<FontSubset, string> = { latin: 'Garamond', 'latin-ext': 'Garamond Ext' };
const FACES: [FontWeight, FontStyle][] = [[400, 'normal'], [400, 'italic'], [600, 'normal'], [600, 'italic']];

let registered: PdfFonts | null = null;

/** Registers EB Garamond, Latin first and Latin Extended to fall back on for letters it lacks. */
export function registerFonts(source: FontSource): PdfFonts {
  if (registered) return registered;
  for (const subset of Object.keys(FAMILY) as FontSubset[]) {
    Font.register({
      family: FAMILY[subset],
      fonts: FACES.map(([fontWeight, fontStyle]) => ({ src: source(subset, fontWeight, fontStyle), fontWeight, fontStyle })),
    });
  }
  // Break lines between words only: hyphenated names read badly in a game book.
  Font.registerHyphenationCallback(word => [word]);
  registered = { body: [FAMILY.latin, FAMILY['latin-ext']] };
  return registered;
}

/** The fonts PDF readers carry, for tests and when EB Garamond isn't registered. */
export const BUILT_IN_FONTS: PdfFonts = { body: 'Times-Roman' };

/** The face file's name in @fontsource/eb-garamond. */
export const fontFileName = (subset: FontSubset, weight: FontWeight, style: FontStyle) =>
  `eb-garamond-${subset}-${weight}-${style}.woff`;
