// Template: the party's treasury, then each item with its picture and who
// holds it.

import { Text } from '@react-pdf/renderer';
import type { Item } from '../../database.types';
import { holderName, itemLine } from '../../items';
import { formatCoins, formatLine, sumCoins } from '../../treasury';
import { anchor } from '../context';
import { pdfText } from '../markdown';
import { Bullets, DmNotes, Entry, Facts, Field } from '../primitives';
import type { BookSection } from './section';
import { byText, pictureOf, type PdfCtx } from './shared';

/** One item. */
export function ItemEntry({ ctx, item: i, level = 2, holders = true }: { ctx: PdfCtx; item: Item; level?: 2 | 3; holders?: boolean }) {
  const t = ctx.data.tables;
  return (
    <Entry ctx={ctx} id={anchor('item', i.id)} title={i.name || 'Unnamed item'} meta={[itemLine(i), i.value]} picture={pictureOf(ctx, i.image_path)} level={level}>
      <Field ctx={ctx} md={i.description} />
      {holders && <Facts ctx={ctx} label="Held by" items={t.item_holdings.filter(h => h.item_id === i.id).map(h =>
        `${holderName(h, t.player_characters)}${h.quantity > 1 ? ` ×${h.quantity}` : ''}${h.attuned ? ' (attuned)' : ''}`)} />}
      <DmNotes ctx={ctx} md={i.dm_notes} />
    </Entry>
  );
}

export const itemsSection: BookSection = {
  key: 'items',
  count: data => data.tables.items.length + (data.tables.treasury_entries?.length ?? 0),
  body: ctx => {
    const ledger = ctx.data.tables.treasury_entries ?? [];
    return (
      <>
        {ledger.length > 0 && (
          <Entry ctx={ctx} id="treasury" title="Party treasury">
            <Text style={ctx.s.h4}>{pdfText(formatCoins(sumCoins(ledger)) || 'Nothing left.')}</Text>
            <Bullets ctx={ctx} label="Ledger" items={ledger.map(l => [formatLine(l), l.note].filter(Boolean).join(': '))} />
          </Entry>
        )}
        {[...ctx.data.tables.items].sort(byText<Item>(i => i.name)).map(i => <ItemEntry key={i.id} ctx={ctx} item={i} />)}
      </>
    );
  },
};
