// What a part of the campaign book is: how many records it holds, its
// entries on the contents page, and the template that draws it. Its title
// and the dialog's description of it are in sectionInfo.ts.

import type { ReactNode } from 'react';
import type { CampaignExport } from '../../campaignMarkdown';
import type { SectionKey } from '../sectionInfo';
import type { PdfCtx, TocEntryLike } from './shared';

export type { SectionKey };

export interface BookSection {
  key: SectionKey;
  /** How many records it would draw; a part with none is left out. */
  count: (data: CampaignExport) => number;
  /** One line under the part's title. */
  intro?: (ctx: PdfCtx) => string | null;
  /** Lines indented under the part on the contents page. */
  toc?: (ctx: PdfCtx) => TocEntryLike[];
  /** The part's entries. */
  body: (ctx: PdfCtx) => ReactNode;
}
