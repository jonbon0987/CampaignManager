// Small lookups the section templates share.

import type { EntitySessionEntry, ItemHolding } from '../../database.types';
import type { PdfCtx } from '../context';
import { refsToNames } from '../../slashMarkdown';

export type { PdfCtx };
export interface TocEntryLike { id: string; label: string }

/** The picture at a storage path, if it was fetched. */
export const pictureOf = (ctx: PdfCtx, path: string | null | undefined) => (path ? ctx.pictures.get(path) ?? null : null);

/** "Session 3: met the Baron" lines from a record's history. */
export function historyLines(ctx: PdfCtx, type: EntitySessionEntry['entity_type'], id: string): string[] {
  return ctx.data.tables.entity_session_entries
    .filter(e => e.entity_type === type && e.entity_id === id)
    .map(e => `${e.session_id ? `${ctx.names.session.get(e.session_id) ?? 'A session'}: ` : ''}${refsToNames(e.text ?? '').trim()}`)
    .filter(l => l.trim() !== '');
}

/** "Bag of holding ×2 (attuned): from the vault". */
export function holdingLine(ctx: PdfCtx, h: ItemHolding, withHolder = false): string | null {
  const item = ctx.data.tables.items.find(i => i.id === h.item_id);
  if (!item) return null;
  const holder = withHolder ? ` to ${h.pc_id ? ctx.names.pc.get(h.pc_id) ?? 'someone' : 'the party'}` : '';
  return `${item.name}${h.quantity > 1 ? ` ×${h.quantity}` : ''}${h.attuned ? ' (attuned)' : ''}${holder}${h.note ? `: ${h.note}` : ''}`;
}

/** Sorts by a name, ignoring case and reading numbers as numbers. */
export const byText = <T>(name: (r: T) => string | null | undefined) => (a: T, b: T) =>
  (name(a) ?? '').localeCompare(name(b) ?? '', undefined, { sensitivity: 'base', numeric: true });
