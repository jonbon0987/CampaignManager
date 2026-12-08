// The one stat sheet editor, used in the world's bestiary and in its
// campaigns. It saves as you type, like the other entity editors; reading a
// sheet at the table happens in the rail (StatBlockPanel).
//
// The abilities are written a section at a time (Traits, Actions, Bonus
// actions…) and saved together in `content`, each under its heading
// (lib/statSections). Spells have their own editor; their uses are ticked off
// in the rail, and a save here keeps those ticks (withSpentFrom).

import { useEffect, useMemo, useRef, useState } from 'react';
import { TitleInput } from '../ui/TitleInput';
import { useConfirm } from '../../context/ConfirmContext';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useDiscardBlankDraft } from '../../hooks/useDiscardBlankDraft';
import { getAIProvider } from '../../lib/aiProvider';
import { authHeaders } from '../../lib/apiClient';
import { limitFor, maxFor } from '../../lib/fieldLimits';
import {
  buildCompletionPrompt, formFromStatblock, mergeMissing, mergeSheetSections, parsedToMonsterForm, statblockFieldsFromForm, type StatSheetFields,
} from '../../lib/statblockCompletion';
import { hasSectionText, parseSections, serializeSections, type SheetSections } from '../../lib/statSections';
import { isEmptySpellcasting, withSpentFrom } from '../../lib/spellcasting';
import { FieldIdContext } from '../ui/fieldContext';
import { SpellsEditor } from '../statSheet/SpellsEditor';
import { useSrdEdition } from '../../hooks/useSrdEdition';
import { sheetEdition } from '../../lib/srd';
import { useOptionalSections } from './useOptionalSections';
import { AddSections } from './AddSections';
import { Button } from '../ui/Button';
import { OverflowMenu } from '../ui/OverflowMenu';
import { SaveStatusIndicator } from '../ui/SaveStatusIndicator';
import { SlashField } from '../ui/SlashField';
import { AbilityInput } from '../tabs/CreatureStatblocks';
import { ABILITY_KEYS, CREATURE_TYPES, type MonsterForm, type MonsterTextKey } from '../../lib/statblocks';
import type { EntityScope } from './types';
import type { MonsterStatblock } from '../../lib/database.types';
import { Input, Select } from '../ui/Input';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Optional = 'bonus' | 'reactions' | 'legendary' | 'lair' | 'spells';
const OPTIONAL_LABEL: Record<Optional, string> = {
  bonus: 'Bonus actions', reactions: 'Reactions', legendary: 'Legendary actions', lair: 'Lair actions', spells: 'Spells & cantrips',
};
const SECTION_HINT: Record<Exclude<keyof SheetSections, 'overview'>, string> = {
  traits: 'Always-on abilities: Magic Resistance. Advantage on saves against spells…',
  actions: 'One per line: Multiattack. The ogre makes two Greatclub attacks.',
  bonus: 'Nimble Escape. Disengages or hides.',
  reactions: 'Parry. Adds 2 to its AC against one melee attack that would hit it.',
  legendary: 'Can take 3 legendary actions… then each option on its own line.',
  lair: 'On initiative count 20, the lair…',
};

export function StatSheetEditor({ statblock, scope, save, remove, onDeleted, onView }: {
  statblock: MonsterStatblock;
  scope: EntityScope;
  save: (fields: StatSheetFields) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  onDeleted?: () => void;
  /** Read the sheet in the rail. */
  onView?: () => void;
}) {
  const confirm = useConfirm();
  const [form, setForm] = useState<MonsterForm>(() => formFromStatblock(statblock));
  // Spells are picked from the SRD the sheet came from, else the campaign's (or world's) rules.
  const campaignEdition = useSrdEdition();
  const srdEd = sheetEdition(statblock) ?? campaignEdition;
  // The abilities, a section at a time; the sheet's content is them put back together.
  const [sections, setSections] = useState<SheetSections>(() => parseSections(statblock.content));
  const sheet = useMemo(() => ({ ...form, content: serializeSections(sections) }), [form, sections]);
  // Uses ticked off in the rail while this is open: a save keeps them.
  const spentNow = useRef(statblock.spellcasting);
  useEffect(() => { spentNow.current = statblock.spellcasting; }, [statblock.spellcasting]);
  const { status, saveNow } = useAutoSave({
    data: sheet,
    onSave: async data => { await save(statblockFieldsFromForm({ ...data, spellcasting: withSpentFrom(data.spellcasting, spentNow.current) })); },
    delay: 800,
  });
  useDiscardBlankDraft(statblock.id, !sheet.name.trim() && !sheet.content.trim() && isEmptySpellcasting(sheet.spellcasting), remove);

  const optional = useOptionalSections<Optional>({
    bonus: !!sections.bonus.trim(),
    reactions: !!sections.reactions.trim(),
    legendary: !!sections.legendary.trim(),
    lair: !!sections.lair.trim(),
    spells: !isEmptySpellcasting(form.spellcasting),
  });
  const setSection = (key: keyof SheetSections, value: string) => setSections(prev => ({ ...prev, [key]: value }));

  // "Fill in missing details" rewrites the rich-text fields, which read their
  // value only on mount; the nonce remounts them.
  const [fillNonce, setFillNonce] = useState(0);
  const [filling, setFilling] = useState(false);
  const [fillError, setFillError] = useState('');

  const set = (key: MonsterTextKey, value: string) => setForm(f => ({ ...f, [key]: value }));
  const field = (key: MonsterTextKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set(key, e.target.value);

  const fillMissing = async () => {
    setFillError('');
    setFilling(true);
    try {
      const res = await fetch('/api/generate-creature', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ prompt: buildCompletionPrompt(sheet), provider: getAIProvider() }),
      });
      const data = await res.json() as { text?: string; error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? `Server error: ${res.status}`);
      const jsonText = (data.text ?? '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      const generated = parsedToMonsterForm(JSON.parse(jsonText) as Record<string, unknown>);
      setForm(prev => mergeMissing(prev, generated));
      setSections(prev => mergeSheetSections(prev, generated.content));
      setFillNonce(n => n + 1);
    } catch (err) {
      setFillError(`Couldn't fill in the sheet: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setFilling(false);
    }
  };

  const handleDelete = async () => {
    if (await confirm({ title: 'Delete this stat sheet?', message: 'Encounters and NPCs that use it will lose it. You can undo this from its toast or Recently deleted.', confirmLabel: 'Delete', danger: true })) {
      await remove(statblock.id);
      onDeleted?.();
    }
  };

  const text = (key: MonsterTextKey, label: string, hint: string) => (
    <div className="as-fl">
      <label className="as-ll" htmlFor={`sb-${key}-${statblock.id}`}>{label}</label>
      <Input look="inline" id={`sb-${key}-${statblock.id}`} value={form[key]} onChange={field(key)} placeholder={hint}
        maxLength={limitFor('monster_statblocks', key)} />
    </div>
  );

  const sectionField = (key: keyof SheetSections, label: string, placeholder: string, note?: string) => {
    const id = `sb-${key}-${statblock.id}`;
    return (
      <div className="as-fl">
        <span className="as-ll" id={`${id}-label`}>{label}</span>
        {note && <p className="ss-hint" style={{ margin: '2px 0 4px' }}>{note}</p>}
        <FieldIdContext.Provider value={id}>
          <SlashField key={`${key}-${fillNonce}`} value={sections[key]} onChange={v => setSection(key, v)} minHeight={key === 'actions' ? '120px' : '72px'}
            placeholder={placeholder} maxLength={limitFor('monster_statblocks', 'content')} />
        </FieldIdContext.Provider>
      </div>
    );
  };

  return (
    <div className="cm-detail">
      <div className="as-bar">
        <SaveStatusIndicator status={status} onRetry={saveNow} />
        <div className="as-spacer" />
        {onView && <Button variant="secondary" size="sm" onClick={() => void saveNow().then(onView)}>View sheet</Button>}
        <Button variant="secondary" size="sm" onClick={() => void fillMissing()} disabled={filling}
          title="Let the assistant complete the empty fields, keeping what you've entered"
          style={{ color: 'var(--arcane)', background: 'var(--arcane-bg)', borderColor: 'var(--arcane-line)' }}>
          {filling ? 'Filling in…' : '✦ Fill in missing details'}
        </Button>
        <OverflowMenu items={[{ label: 'Delete stat sheet', danger: true, onClick: handleDelete }]} />
      </div>
      {fillError && <p className="as-empty-note" style={{ color: 'var(--red)' }}>{fillError}</p>}

      <div className="cm-eyebrow">{scope === 'world' ? 'Stat sheet · in canon' : 'Stat sheet'}</div>

      <TitleInput value={form.name} onChange={e => set('name', e.target.value)} placeholder="Creature name…" maxLength={limitFor('monster_statblocks', 'name')} aria-label="Name" />

      <div className="as-meta">
        <div className="as-mi">
          <label className="as-ml" htmlFor={`sb-type-${statblock.id}`}>Type</label>
          <Select look="inline" id={`sb-type-${statblock.id}`} value={form.creature_type} onChange={field('creature_type')}>
            {CREATURE_TYPES.map(t => <option key={t} value={t}>{cap(t)}</option>)}
          </Select>
        </div>
        <div className="as-mi">
          <label className="as-ml" htmlFor={`sb-cr-${statblock.id}`}>CR</label>
          <Input look="inline" id={`sb-cr-${statblock.id}`} value={form.challenge_rating} onChange={field('challenge_rating')}
            placeholder="e.g. 1/4" maxLength={limitFor('monster_statblocks', 'challenge_rating')} style={{ width: 72 }} />
        </div>
      </div>

      {text('tags', 'Tags', 'Comma-separated: boss, undead, ranged…')}

      <div className="as-grid-3">
        <div className="as-fl">
          <label className="as-ll" htmlFor={`sb-ac-${statblock.id}`}>Armor class</label>
          <Input look="inline" id={`sb-ac-${statblock.id}`} type="number" inputMode="numeric" min={1} max={30} value={form.armor_class} onChange={field('armor_class')} placeholder="e.g. 15" />
          <Input look="inline" value={form.ac_descriptor} onChange={field('ac_descriptor')} placeholder="e.g. natural armor" maxLength={limitFor('monster_statblocks', 'ac_descriptor')} aria-label="Armor" />
        </div>
        <div className="as-fl">
          <label className="as-ll" htmlFor={`sb-hp-${statblock.id}`}>Hit points</label>
          <Input look="inline" id={`sb-hp-${statblock.id}`} type="number" inputMode="numeric" min={1} max={maxFor('monster_statblocks', 'hit_points')} value={form.hit_points} onChange={field('hit_points')} placeholder="e.g. 45" />
          <Input look="inline" value={form.hit_dice} onChange={field('hit_dice')} placeholder="e.g. 6d10+12" maxLength={limitFor('monster_statblocks', 'hit_dice')} aria-label="Hit dice" />
        </div>
        {text('speed', 'Speed', 'e.g. 30 ft., fly 60 ft.')}
      </div>

      <div className="as-fl">
        <span className="as-ll">Ability scores</span>
        <div className="sb-abilities">
          {ABILITY_KEYS.map(({ key, label }) => <AbilityInput key={key} label={label} value={form[key]} onChange={field(key)} />)}
        </div>
      </div>

      <div className="as-grid-2">
        {text('saving_throws', 'Saving throws', 'e.g. Dex +4, Con +6')}
        {text('skills', 'Skills', 'e.g. Perception +5, Stealth +4')}
      </div>
      <div className="as-grid-3">
        {text('damage_resistances', 'Resistances', 'e.g. fire, cold')}
        {text('damage_immunities', 'Immunities', 'e.g. poison')}
        {text('condition_immunities', 'Condition immunities', 'e.g. charmed')}
      </div>
      <div className="as-grid-2">
        {text('senses', 'Senses', 'e.g. darkvision 60 ft., passive Perception 15')}
        {text('languages', 'Languages', 'e.g. Common, Draconic')}
      </div>

      {sections.overview && sectionField('overview', 'Overview', 'Size, type and alignment, or a line that heads the abilities.', !hasSectionText(sections)
        ? 'Written before stat sheets had sections. Move each trait and action into its section below, so they read apart at the table.'
        : undefined)}
      {sectionField('traits', 'Traits', SECTION_HINT.traits)}
      {sectionField('actions', 'Actions', SECTION_HINT.actions)}
      {optional.shown('bonus') && sectionField('bonus', 'Bonus actions', SECTION_HINT.bonus)}
      {optional.shown('reactions') && sectionField('reactions', 'Reactions', SECTION_HINT.reactions)}
      {optional.shown('legendary') && sectionField('legendary', 'Legendary actions', SECTION_HINT.legendary)}
      {optional.shown('lair') && sectionField('lair', 'Lair actions', SECTION_HINT.lair)}
      {optional.shown('spells') && (
        <div className="as-fl">
          <span className="as-ll">Spells & cantrips</span>
          <SpellsEditor key={`spells-${fillNonce}`} idBase={`sb-spells-${statblock.id}`} value={form.spellcasting} edition={srdEd}
            onChange={next => setForm(f => ({ ...f, spellcasting: next }))} />
        </div>
      )}
      <AddSections hidden={optional.hidden} labels={OPTIONAL_LABEL} onAdd={optional.add} />

      <div className="as-fl">
        <label className="as-ll">DM notes</label>
        <SlashField key={`dmnotes-${fillNonce}`} value={form.dm_notes} onChange={v => set('dm_notes', v)} minHeight="80px"
          placeholder="Tactics, encounter context, flavour…" maxLength={limitFor('monster_statblocks', 'dm_notes')} />
      </div>
    </div>
  );
}
