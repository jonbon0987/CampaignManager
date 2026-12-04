// Template: the party, one entry per player character, then the party's stash.

import { Text } from '@react-pdf/renderer';
import type { PlayerCharacter } from '../../database.types';
import { anchor } from '../context';
import { pick } from '../../campaignMarkdown';
import { Bullets, DmNotes, Entry, Facts, Field } from '../primitives';
import type { BookSection } from './section';
import { byText, historyLines, holdingLine, pictureOf, type PdfCtx } from './shared';

/** One player character. */
export function PcEntry({ ctx, pc }: { ctx: PdfCtx; pc: PlayerCharacter }) {
  const { names, data } = ctx;
  const stats = [pc.armor_class ? `AC ${pc.armor_class}` : null, pc.max_hp ? `HP ${pc.max_hp}` : null,
    pc.passive_perception ? `passive Perception ${pc.passive_perception}` : null, pc.spell_save_dc ? `spell save DC ${pc.spell_save_dc}` : null];
  return (
    <Entry ctx={ctx} id={anchor('pc', pc.id)} title={names.pc.get(pc.id)!} picture={pictureOf(ctx, pc.portrait_path)}
      meta={[[pc.race, pc.class].filter(Boolean).join(' '), pc.level ? `level ${pc.level}` : null,
        pc.player_name ? `played by ${pc.player_name}` : null, pc.is_active ? null : 'no longer playing']}>
      {stats.some(Boolean) && <Text style={ctx.s.facts}>{stats.filter(Boolean).join(' · ')}</Text>}
      <Facts ctx={ctx} label="Factions" items={pick(names.faction, pc.faction_ids)} />
      <Facts ctx={ctx} label="Key NPCs" items={pick(names.npc, pc.key_npc_ids)} />
      <Field ctx={ctx} label="Background" md={pc.background} />
      <Field ctx={ctx} label="Story hooks" md={pc.story_hooks} />
      {!pc.key_npc_ids?.length && <Field ctx={ctx} label="Key NPCs" md={pc.key_npcs} />}
      <Bullets ctx={ctx} label="Carrying" items={data.tables.item_holdings.filter(h => h.pc_id === pc.id).flatMap(h => holdingLine(ctx, h) ?? [])} />
      <Bullets ctx={ctx} label="History" items={historyLines(ctx, 'pc', pc.id)} />
      <DmNotes ctx={ctx} md={pc.dm_notes} />
    </Entry>
  );
}

const ordered = (pcs: PlayerCharacter[]) =>
  [...pcs].sort((a, b) => Number(b.is_active) - Number(a.is_active) || byText<PlayerCharacter>(p => p.character_name)(a, b));

export const partySection: BookSection = {
  key: 'party',
  count: data => data.tables.player_characters.length,
  intro: ctx => {
    const active = ctx.data.tables.player_characters.filter(p => p.is_active);
    const levels = active.map(p => p.level).filter((l): l is number => !!l);
    const avg = levels.length ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : null;
    return `${active.length} adventurer${active.length === 1 ? '' : 's'}${avg ? `, around level ${avg}` : ''}.`;
  },
  body: ctx => {
    const stash = ctx.data.tables.item_holdings.filter(h => !h.pc_id).flatMap(h => holdingLine(ctx, h) ?? []);
    return (
      <>
        {ordered(ctx.data.tables.player_characters).map(pc => <PcEntry key={pc.id} ctx={ctx} pc={pc} />)}
        {stash.length > 0 && (
          <Entry ctx={ctx} title="The party’s stash"><Bullets ctx={ctx} items={stash} /></Entry>
        )}
      </>
    );
  },
};
