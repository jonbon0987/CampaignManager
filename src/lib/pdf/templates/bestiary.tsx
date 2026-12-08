// Template: stat sheets, drawn as classic stat blocks: name and type, the
// defences, the six abilities, the properties, then each section of traits and
// actions under its heading, and the spells.

import { Text, View } from '@react-pdf/renderer';
import type { MonsterStatblock } from '../../database.types';
import { anchor } from '../context';
import { Markdown, pdfText } from '../markdown';
import { parseSections, SHEET_SECTIONS } from '../../statSections';
import { castingLine, spellLines } from '../../spellcasting';
import { Anchor, DmNotes, bookmarkProp } from '../primitives';
import type { BookSection } from './section';
import { byText, type PdfCtx } from './shared';

const modifier = (score: number) => {
  const m = Math.floor((score - 10) / 2);
  return `${m >= 0 ? '+' : '–'}${Math.abs(m)}`;
};

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

/** One stat block. */
export function StatBlock({ ctx, statblock: m }: { ctx: PdfCtx; statblock: MonsterStatblock }) {
  const { s } = ctx;
  const line = (label: string, value: string | number | null | undefined) =>
    value != null && String(value).trim() !== ''
      ? <Text key={label} style={s.statLine}><Text style={s.statLabel}>{label} </Text>{pdfText(String(value))}</Text>
      : null;
  const props: [string, string | null][] = [
    ['Saving Throws', m.saving_throws], ['Skills', m.skills], ['Damage Resistances', m.damage_resistances],
    ['Damage Immunities', m.damage_immunities], ['Condition Immunities', m.condition_immunities],
    ['Senses', m.senses], ['Languages', m.languages], ['Challenge', m.challenge_rating],
  ];
  const hasScores = ABILITIES.some(a => m[a] != null);
  const sections = parseSections(m.content);
  return (
    <View style={s.stat} {...bookmarkProp(m.name || 'Unnamed creature')}>
      <View wrap={false} minPresenceAhead={60}>
        <Anchor ctx={ctx} id={anchor('statblock', m.id)} />
        <Text style={s.statName}>{pdfText(m.name || 'Unnamed creature')}</Text>
        {m.creature_type && <Text style={s.statType}>{pdfText(m.creature_type)}</Text>}
        <View style={s.statRule} />
        {line('Armor Class', m.armor_class ? `${m.armor_class}${m.ac_descriptor ? ` (${m.ac_descriptor})` : ''}` : null)}
        {line('Hit Points', m.hit_points ? `${m.hit_points}${m.hit_dice ? ` (${m.hit_dice})` : ''}` : null)}
        {line('Speed', m.speed)}
        {hasScores && (
          <>
            <View style={s.statRule} />
            <View style={s.abilities}>
              {ABILITIES.map(a => (
                <View key={a} style={s.ability}>
                  <Text style={s.abilityName}>{a.toUpperCase()}</Text>
                  <Text style={s.abilityScore}>{m[a] == null ? '—' : `${m[a]} (${modifier(m[a]!)})`}</Text>
                </View>
              ))}
            </View>
          </>
        )}
        {props.some(([, v]) => v?.trim()) && <View style={s.statRule} />}
        {props.map(([k, v]) => line(k, v))}
      </View>
      {(m.content?.trim() || m.spellcasting) && <View style={s.statRule} />}
      <Markdown md={sections.overview} s={s} />
      {SHEET_SECTIONS.map(({ key, label }) => sections[key] && (
        <View key={key}>
          <Text style={s.statSection} minPresenceAhead={24}>{label}</Text>
          <Markdown md={sections[key]} s={s} />
        </View>
      ))}
      {m.spellcasting && (
        <View wrap={false}>
          <Text style={s.statSection}>Spells &amp; cantrips</Text>
          {castingLine(m.spellcasting) && <Text style={[s.statLine, s.meta]}>{pdfText(castingLine(m.spellcasting))}</Text>}
          {spellLines(m.spellcasting).map(l => {
            const [head, ...rest] = l.split(': ');
            return <Text key={l} style={s.statLine}><Text style={s.statLabel}>{pdfText(head)}{rest.length ? ': ' : ''}</Text>{pdfText(rest.join(': '))}</Text>;
          })}
        </View>
      )}
      {m.tags?.trim() && <Text style={[s.meta, { marginTop: 4 }]}>{pdfText(m.tags)}</Text>}
      <DmNotes ctx={ctx} md={m.dm_notes} />
    </View>
  );
}

export const bestiarySection: BookSection = {
  key: 'bestiary',
  count: data => data.tables.monster_statblocks.length,
  body: ctx => [...ctx.data.tables.monster_statblocks].sort(byText<MonsterStatblock>(m => m.name)).map(m => <StatBlock key={m.id} ctx={ctx} statblock={m} />),
};
