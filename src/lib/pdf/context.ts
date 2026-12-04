// What every PDF template is handed: the campaign's records, name lookups, the
// styles, the pictures, and the page numbers found on the previous layout pass
// (for the contents page).

import { namesOf, type CampaignExport, type Names } from '../campaignMarkdown';
import { makeStyles, type PdfFonts, type PdfPalette, type PdfStyles } from './theme';

/** A picture ready for the PDF: a JPEG or PNG data URL and its size in pixels. */
export interface PdfPicture { src: string; width: number; height: number }

export interface PdfOptions {
  /** Include the DM's private notes. On by default: the book is for the DM. */
  dmNotes: boolean;
}

export interface PdfCtx {
  data: CampaignExport;
  names: Names;
  s: PdfStyles;
  palette: PdfPalette;
  /** Pictures by their storage path. A picture that's missing is simply left out. */
  pictures: Map<string, PdfPicture>;
  options: PdfOptions;
  /** Page numbers by anchor id, from the previous pass (empty on the first). */
  pages: Map<string, number>;
  /** Page numbers by anchor id, filled in as this pass lays out the pages. */
  found: Map<string, number>;
  /** The book's title, for the running head. */
  title: string;
}

export function makeCtx(args: {
  data: CampaignExport; palette: PdfPalette; fonts: PdfFonts; pictures?: Map<string, PdfPicture>;
  options?: Partial<PdfOptions>; pages?: Map<string, number>; title: string;
}): PdfCtx {
  return {
    data: args.data,
    names: namesOf(args.data),
    s: makeStyles(args.palette, args.fonts),
    palette: args.palette,
    pictures: args.pictures ?? new Map(),
    options: { dmNotes: true, ...args.options },
    pages: args.pages ?? new Map(),
    found: new Map(),
    title: args.title,
  };
}

/** The anchor id of a record, for links and the contents page. */
export const anchor = (kind: string, id: string) => `${kind}-${id}`;
