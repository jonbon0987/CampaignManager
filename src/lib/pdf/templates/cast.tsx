// Template: the cast, one entry per NPC (the campaign's own and the world canon
// it uses), then who is tied to whom.

import type { NPC } from '../../database.types';
import { pick } from '../../campaignMarkdown';
import { anchor } from '../context';
import { Bullets, DmNotes, Entry, Facts, Field } from '../primitives';
import type { BookSection } from './section';
import { byText, historyLines, pictureOf, type PdfCtx } from './shared';

export const allNpcs = (ctx: PdfCtx) => [...ctx.data.tables.npcs, ...ctx.data.canon.npcs];

/** One NPC. `brief` leaves out their history, for an appendix. */
export function NpcEntry({ ctx, npc, brief = false, level = 2 }: { ctx: PdfCtx; npc: NPC; brief?: boolean; level?: 2 | 3 }) {
  const { names } = ctx;
  const canon = ctx.data.canon.npcs.some(n => n.id === npc.id);
  return (
    <Entry ctx={ctx} id={anchor('npc', npc.id)} title={names.npc.get(npc.id)!} picture={pictureOf(ctx, npc.portrait_path)} level={level}
      meta={[npc.role, npc.status !== 'active' ? npc.status : null, npc.disposition, npc.met_by_pcs ? 'met by the party' : null, canon && !brief ? 'world canon' : null]}>
      <Facts ctx={ctx} label="Where" items={npc.location_id ? pick(names.place, [npc.location_id]) : npc.location ? [npc.location] : []} />
      <Facts ctx={ctx} label="Factions" items={npc.faction_ids?.length ? pick(names.faction, npc.faction_ids) : npc.affiliation ? [npc.affiliation] : []} />
      <Facts ctx={ctx} label="Stat sheet" items={pick(names.statblock, [npc.statblock_id])} />
      <Field ctx={ctx} label="Description" md={npc.description} />
      <Field ctx={ctx} label="Personality" md={npc.personality} />
      <Field ctx={ctx} label="Ideals" md={npc.ideals} />
      <Field ctx={ctx} label="Flaws" md={npc.flaws} />
      <Field ctx={ctx} label="Hooks and motivations" md={npc.hooks_motivations} />
      <Field ctx={ctx} label="Roleplay notes" md={npc.roleplay_notes} />
      {!brief && <Bullets ctx={ctx} label="History" items={historyLines(ctx, 'npc', npc.id)} />}
      <DmNotes ctx={ctx} md={npc.dm_notes} />
    </Entry>
  );
}

function relationships(ctx: PdfCtx): string[] {
  const { names } = ctx;
  const who = (kind: string, id: string) => (kind === 'pc' ? names.pc : kind === 'faction' ? names.faction : names.npc).get(id) ?? 'someone since deleted';
  return ctx.data.tables.character_relationships.map(r =>
    `${who(r.from_kind, r.from_id)} and ${who(r.to_kind, r.to_id)}: ${r.relationship_type}${r.label ? ` (${r.label})` : ''}`);
}

export const castSection: BookSection = {
  key: 'cast',
  count: data => data.tables.npcs.length + data.canon.npcs.length,
  intro: ctx => {
    const n = allNpcs(ctx).length;
    const canon = ctx.data.canon.npcs.length;
    return `${n} ${n === 1 ? 'person' : 'people'}${canon ? `, ${canon} of them from the world’s canon` : ''}, in alphabetical order.`;
  },
  body: ctx => {
    const ties = relationships(ctx);
    return (
      <>
        {allNpcs(ctx).sort(byText<NPC>(n => n.name)).map(n => <NpcEntry key={n.id} ctx={ctx} npc={n} />)}
        {ties.length > 0 && <Entry ctx={ctx} title="Relationships"><Bullets ctx={ctx} items={ties} /></Entry>}
      </>
    );
  },
};
