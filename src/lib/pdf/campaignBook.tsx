// The "campaign book" PDF: the whole campaign as a master document, a part per
// kind of record (party, cast, places, modules…), each drawn by its section
// template, with a cover and a linked contents page.

import { Document } from '@react-pdf/renderer';
import { localToday } from '../sessionLifecycle';
import type { CampaignExport } from '../campaignMarkdown';
import type { PdfCtx } from './context';
import { pdfText } from './markdown';
import { BookPage, Contents, Cover, PartOpener, type TocEntry } from './primitives';
import type { BookSection } from './templates/section';
import { ALL_SECTION_KEYS, sectionTitle, type SectionKey } from './sectionInfo';
import { overviewSection } from './templates/overview';
import { partySection } from './templates/party';
import { castSection } from './templates/cast';
import { factionsSection } from './templates/factions';
import { placesSection } from './templates/places';
import { loreSection } from './templates/lore';
import { threadsSection } from './templates/threads';
import { modulesSection } from './templates/modules';
import { sessionsSection } from './templates/sessions';
import { encountersSection } from './templates/encounters';
import { bestiarySection } from './templates/bestiary';
import { itemsSection } from './templates/items';

/** Every part the campaign book can hold, in the order it prints them. */
export const BOOK_SECTIONS: BookSection[] = [
  overviewSection, partySection, castSection, factionsSection, placesSection, loreSection,
  threadsSection, modulesSection, sessionsSection, encountersSection, bestiarySection, itemsSection,
];

export { ALL_SECTION_KEYS };

/** The parts that would print for this campaign: the chosen ones that have something in them. */
export const sectionsWithContent = (data: CampaignExport, keys: SectionKey[] = ALL_SECTION_KEYS) =>
  BOOK_SECTIONS.filter(s => keys.includes(s.key) && s.count(data) > 0);

const partId = (key: SectionKey) => `part-${key}`;

export function CampaignBook({ ctx, sections }: { ctx: PdfCtx; sections: SectionKey[] }) {
  const { campaign: c, world, tables: t } = ctx.data;
  const parts = sectionsWithContent(ctx.data, sections);
  const toc: TocEntry[] = parts.flatMap(sec => [
    { id: partId(sec.key), label: sectionTitle(sec.key) },
    ...(sec.toc?.(ctx) ?? []).map(e => ({ ...e, sub: true })),
  ]);
  const title = c.title?.trim() || c.name || 'Campaign';
  const played = t.sessions.filter(s => s.status === 'done').length;
  const party = t.player_characters.filter(p => p.is_active).map(p => p.character_name).filter(Boolean);

  return (
    <Document title={pdfText(title)} subject="Campaign book" creator="Campaign Manager" producer="Campaign Manager">
      <Cover ctx={ctx} eyebrow="Campaign book" title={title}
        lines={[
          world ? `A campaign in ${world.name}` : '',
          party.length ? `With ${party.length > 2 ? `${party.slice(0, -1).join(', ')} and ${party.at(-1)}` : party.join(' and ')}` : '',
          played ? `${played} session${played === 1 ? '' : 's'} played` : '',
        ]}
        blurb={c.description}
        foot={`${ctx.options.dmNotes ? 'For the DM · ' : ''}${localToday(new Date(ctx.data.exportedAt))}`} />
      <Contents ctx={ctx} entries={toc} />
      {parts.map((sec, i) => (
        <BookPage key={sec.key} ctx={ctx} section={sectionTitle(sec.key)} bookmark={sectionTitle(sec.key)}>
          <PartOpener ctx={ctx} id={partId(sec.key)} eyebrow={`Part ${i + 1}`} title={sectionTitle(sec.key)} intro={sec.intro?.(ctx)} />
          {sec.body(ctx)}
        </BookPage>
      ))}
    </Document>
  );
}
