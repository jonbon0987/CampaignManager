// Template: encounters (who's in the fight, how hard it is) and random tables
// drawn as roll tables.

import { Text, View } from '@react-pdf/renderer';
import type { Encounter, RandomEncounterTable } from '../../database.types';
import { parseCombatants } from '../../campaignMarkdown';
import { normalizeDie, parseEntries, weightedRanges } from '../../randomEncounter';
import { refsToNames } from '../../slashMarkdown';
import { anchor } from '../context';
import { pdfText } from '../markdown';
import { Bullets, DmNotes, Entry, Field } from '../primitives';
import type { BookSection } from './section';
import { byText, type PdfCtx } from './shared';

/** "2 × Goblin (CR 1/4): guards the gate". */
export function combatantLines(ctx: PdfCtx, e: Encounter): string[] {
  return parseCombatants(e.combatants).map(c => {
    const name = (c.statblock_id && ctx.names.statblock.get(c.statblock_id)) || c.name || 'Unnamed creature';
    return `${c.count > 1 ? `${c.count} × ` : ''}${name}${c.challenge_rating ? ` (CR ${c.challenge_rating})` : ''}${c.notes ? `: ${c.notes}` : ''}`;
  });
}

/** One encounter. */
export function EncounterEntry({ ctx, encounter: e, level = 2 }: { ctx: PdfCtx; encounter: Encounter; level?: 2 | 3 | 4 }) {
  return (
    <Entry ctx={ctx} id={anchor('encounter', e.id)} title={ctx.names.encounter.get(e.id)!} level={level}
      meta={[e.difficulty, e.environment, e.party_size ? `for ${e.party_size} players` : null, e.party_level ? `of level ${e.party_level}` : null]}>
      <Bullets ctx={ctx} label="Creatures" items={combatantLines(ctx, e)} />
      <Field ctx={ctx} md={e.description} />
      <DmNotes ctx={ctx} md={e.dm_notes} />
    </Entry>
  );
}

/** One random table: a roll column, the result and its details. */
export function RandomTableEntry({ ctx, table: r }: { ctx: PdfCtx; table: RandomEncounterTable }) {
  const { s } = ctx;
  const die = normalizeDie(r.die_size);
  const entries = parseEntries(r.entries);
  const ranges = weightedRanges(entries, die);
  const cell = (md: string | null | undefined) => pdfText(refsToNames(md ?? '').replace(/\s+/g, ' ').trim());
  return (
    <Entry ctx={ctx} id={anchor('table', r.id)} title={r.name || 'Untitled table'} meta={[r.subtitle, r.kind, `d${die}`, r.environment]}>
      <Field ctx={ctx} md={r.description} />
      {entries.length > 0 && (
        <View style={s.table}>
          <View style={s.tr} wrap={false}>
            <Text style={[s.th, { width: '12%' }]}>d{die}</Text>
            <Text style={[s.th, { width: '30%' }]}>Result</Text>
            <Text style={[s.th, { width: '58%' }]}>Details</Text>
          </View>
          {entries.map((en, i) => (
            <View key={i} style={i % 2 === 1 ? s.trAlt : s.tr} wrap={false}>
              <Text style={[s.td, { width: '12%' }]}>{ranges[i].lo === ranges[i].hi ? ranges[i].lo : `${ranges[i].lo}–${ranges[i].hi}`}</Text>
              <Text style={[s.td, { width: '30%', fontWeight: 600 }]}>{cell(en.name)}</Text>
              <Text style={[s.td, { width: '58%' }]}>{cell(en.description)}</Text>
            </View>
          ))}
        </View>
      )}
      <DmNotes ctx={ctx} md={r.dm_notes} />
    </Entry>
  );
}

export const encountersSection: BookSection = {
  key: 'encounters',
  count: data => data.tables.encounters.length + data.tables.random_encounter_tables.length,
  body: ctx => {
    const t = ctx.data.tables;
    const tables = [...t.random_encounter_tables].sort((a, b) => a.sort_order - b.sort_order || byText<RandomEncounterTable>(x => x.name)(a, b));
    return (
      <>
        {[...t.encounters].sort((a, b) => a.sort_order - b.sort_order || byText<Encounter>(x => x.name)(a, b))
          .map(e => <EncounterEntry key={e.id} ctx={ctx} encounter={e} />)}
        {tables.length > 0 && (
          <View style={{ marginTop: t.encounters.length > 0 ? 10 : 0 }}>
            <Text style={[ctx.s.partTitle, { fontSize: 22, marginBottom: 10 }]} minPresenceAhead={120}>Random tables</Text>
            {tables.map(r => <RandomTableEntry key={r.id} ctx={ctx} table={r} />)}
          </View>
        )}
      </>
    );
  },
};
