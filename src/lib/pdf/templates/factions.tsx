// Template: the factions, their agendas, key figures and members.

import type { Faction } from '../../database.types';
import { pick } from '../../campaignMarkdown';
import { anchor } from '../context';
import { Bullets, DmNotes, Entry, Facts, Field } from '../primitives';
import { allNpcs } from './cast';
import type { BookSection } from './section';
import { byText, historyLines, type PdfCtx } from './shared';

/** One faction. */
export function FactionEntry({ ctx, faction: f, level = 2 }: { ctx: PdfCtx; faction: Faction; level?: 2 | 3 }) {
  const { names } = ctx;
  return (
    <Entry ctx={ctx} id={anchor('faction', f.id)} title={names.faction.get(f.id)!} meta={[f.faction_type]} level={level}>
      <Facts ctx={ctx} label="Key figures" items={f.key_figure_ids?.length ? pick(names.npc, f.key_figure_ids) : []} />
      <Facts ctx={ctx} label="Members" items={allNpcs(ctx).filter(n => n.faction_ids?.includes(f.id)).map(n => names.npc.get(n.id)!)} />
      <Field ctx={ctx} label="Overview" md={f.overview} />
      <Field ctx={ctx} label="Agenda" md={f.agenda} />
      {!f.key_figure_ids?.length && <Field ctx={ctx} label="Key figures" md={f.key_figures} />}
      {level === 2 && <Bullets ctx={ctx} label="History" items={historyLines(ctx, 'faction', f.id)} />}
      <DmNotes ctx={ctx} md={f.dm_notes} />
    </Entry>
  );
}

export const factionsSection: BookSection = {
  key: 'factions',
  count: data => data.tables.factions.length,
  body: ctx => [...ctx.data.tables.factions].sort(byText<Faction>(f => f.name)).map(f => <FactionEntry key={f.id} ctx={ctx} faction={f} />),
};
