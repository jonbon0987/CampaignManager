// Template: lore, grouped by category. Secrets are marked, or left out when
// the book is made without DM notes.

import type { LoreEntry as LoreRow } from '../../database.types';
import { slug } from '../../campaignMarkdown';
import { anchor } from '../context';
import { Markdown } from '../markdown';
import { Entry } from '../primitives';
import type { BookSection } from './section';
import { byText, type PdfCtx } from './shared';

const categoryOf = (e: LoreRow) => e.category?.trim() || 'Uncategorized';
const categoryId = (cat: string) => `lore-cat-${slug(cat, 'none')}`;

/** The lore the book shows: all of it, or only what isn't secret. */
export const visibleLore = (ctx: PdfCtx) =>
  [...ctx.data.tables.lore_entries, ...ctx.data.canon.lore_entries].filter(e => ctx.options.dmNotes || !e.dm_only);

/** One lore entry. */
export function LoreEntry({ ctx, entry: e }: { ctx: PdfCtx; entry: LoreRow }) {
  const canon = ctx.data.canon.lore_entries.some(x => x.id === e.id);
  return (
    <Entry ctx={ctx} id={anchor('lore', e.id)} title={e.title || 'Untitled entry'} level={3}
      meta={[e.dm_only ? 'Secret: DM only' : null, canon ? 'world canon' : null]}>
      <Markdown md={e.content} s={ctx.s} />
    </Entry>
  );
}

export const loreSection: BookSection = {
  key: 'lore',
  count: data => data.tables.lore_entries.length + data.canon.lore_entries.length,
  toc: ctx => [...new Set(visibleLore(ctx).map(categoryOf))].sort((a, b) => a.localeCompare(b)).map(c => ({ id: categoryId(c), label: c })),
  body: ctx => {
    const all = visibleLore(ctx);
    const categories = [...new Set(all.map(categoryOf))].sort((a, b) => a.localeCompare(b));
    return categories.map(cat => (
      <Entry key={cat} ctx={ctx} id={categoryId(cat)} title={cat}>
        {all.filter(e => categoryOf(e) === cat).sort(byText<LoreRow>(e => e.title)).map(e => <LoreEntry key={e.id} ctx={ctx} entry={e} />)}
      </Entry>
    ));
  },
};
