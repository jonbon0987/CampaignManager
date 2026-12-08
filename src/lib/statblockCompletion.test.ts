import { describe, it, expect } from 'vitest';
import { parsedToMonsterForm, mergeMissing, buildCompletionPrompt, formFromStatblock, statblockFieldsFromForm } from './statblockCompletion';
import type { MonsterStatblock } from './database.types';
import { emptyMonsterForm, type MonsterForm } from './statblocks';

describe('parsedToMonsterForm', () => {
  it('maps a full JSON object into a form (numbers → strings)', () => {
    const f = parsedToMonsterForm({ name: 'Wolf', challenge_rating: '1/4', armor_class: 13, hit_points: 11, str: 12 });
    expect(f.name).toBe('Wolf');
    expect(f.challenge_rating).toBe('1/4');
    expect(f.armor_class).toBe('13');
    expect(f.hit_points).toBe('11');
    expect(f.str).toBe('12');
  });
  it('leaves absent fields blank and defaults creature_type', () => {
    const f = parsedToMonsterForm({ name: 'X' });
    expect(f.armor_class).toBe('');
    expect(f.senses).toBe('');
    expect(f.creature_type).toBe('monstrosity');
  });
});

describe('mergeMissing', () => {
  it('keeps existing values and only fills blanks', () => {
    const current: MonsterForm = { ...emptyMonsterForm(), name: 'Cave Troll', challenge_rating: '5', armor_class: '15' };
    const generated: MonsterForm = { ...emptyMonsterForm(), name: 'Generated Name', challenge_rating: '3', armor_class: '99', hit_points: '84', speed: '30 ft.' };
    const merged = mergeMissing(current, generated);
    // provided fields preserved
    expect(merged.name).toBe('Cave Troll');
    expect(merged.challenge_rating).toBe('5');
    expect(merged.armor_class).toBe('15');
    // blank fields filled from generated
    expect(merged.hit_points).toBe('84');
    expect(merged.speed).toBe('30 ft.');
  });
  it('never overwrites creature_type', () => {
    const current: MonsterForm = { ...emptyMonsterForm(), creature_type: 'dragon' };
    const generated: MonsterForm = { ...emptyMonsterForm(), creature_type: 'ooze' };
    expect(mergeMissing(current, generated).creature_type).toBe('dragon');
  });
  it('fills only the sections that are empty, and spells only when there are none', () => {
    const current: MonsterForm = { ...emptyMonsterForm(), content: '### Traits\nBrave. Mine.' };
    const generated: MonsterForm = {
      ...emptyMonsterForm(), content: '### Traits\nBrave. Theirs.\n\n### Actions\nClub. +4 to hit.',
      spellcasting: { ability: 'int', save_dc: 12, attack: 4, slots: [], spells: [{ id: 'a', name: 'Light', level: 0, uses: null, used: 0 }] },
    };
    const merged = mergeMissing(current, generated);
    expect(merged.content).toBe('### Traits\nBrave. Mine.\n\n### Actions\nClub. +4 to hit.');
    expect(merged.spellcasting?.spells[0].name).toBe('Light');
    const own = { ...current, spellcasting: { ...generated.spellcasting!, spells: [] , save_dc: 15 } };
    expect(mergeMissing(own, generated).spellcasting?.save_dc).toBe(15);
  });
  it('leaves text written before sections alone', () => {
    const current: MonsterForm = { ...emptyMonsterForm(), content: 'Bite. +3 to hit.' };
    const generated: MonsterForm = { ...emptyMonsterForm(), content: '### Actions\nClaw. +5 to hit.' };
    expect(mergeMissing(current, generated).content).toBe('Bite. +3 to hit.');
  });
  it('ignores whitespace-only current values', () => {
    const current: MonsterForm = { ...emptyMonsterForm(), speed: '   ' };
    const generated: MonsterForm = { ...emptyMonsterForm(), speed: '40 ft.' };
    expect(mergeMissing(current, generated).speed).toBe('40 ft.');
  });
});

describe('buildCompletionPrompt', () => {
  it('lists provided fields to preserve and requests JSON', () => {
    const form: MonsterForm = { ...emptyMonsterForm(), name: 'Shadow Drake', challenge_rating: '4', hit_points: '52' };
    const p = buildCompletionPrompt(form);
    expect(p).toContain('KEEP these EXACTLY');
    expect(p).toContain('- Name: Shadow Drake');
    expect(p).toContain('- Challenge rating: 4');
    expect(p).toContain('- Hit points: 52');
    expect(p).toContain('"hit_dice"'); // JSON spec present
    // empty fields are not listed as provided
    expect(p).not.toContain('- Speed:');
  });
  it('handles an entirely blank form', () => {
    const p = buildCompletionPrompt(emptyMonsterForm());
    // creature_type defaults to monstrosity, so it is the one provided line
    expect(p).toContain('- Creature type: monstrosity');
    expect(p).toContain('Respond with a single JSON object');
  });
  it('requires actions when the sheet has none, asking for them in sections', () => {
    const p = buildCompletionPrompt({ ...emptyMonsterForm(), name: 'X' });
    expect(p).toContain('has no Actions yet');
    expect(p).toContain('### Bonus Actions');
    expect(p).toContain('"spellcasting"');
    const traitsOnly = buildCompletionPrompt({ ...emptyMonsterForm(), content: '### Traits\nBrave. Advantage.' });
    expect(traitsOnly).toContain('has no Actions yet');
  });
  it('does not demand actions when they are written, or the text predates sections', () => {
    expect(buildCompletionPrompt({ ...emptyMonsterForm(), content: '### Actions\nMultiattack. Two attacks.' })).not.toContain('has no Actions yet');
    expect(buildCompletionPrompt({ ...emptyMonsterForm(), content: 'Multiattack. The creature makes two attacks.' })).not.toContain('has no Actions yet');
  });
  it('lists the spells already given', () => {
    const p = buildCompletionPrompt({ ...emptyMonsterForm(), spellcasting: { ability: 'wis', save_dc: 13, attack: null, slots: [], spells: [{ id: 'a', name: 'Bless', level: 1, uses: 2, used: 0 }] } });
    expect(p).toContain('- Spellcasting: Wisdom · spell save DC 13; Bless (1st level): 2/day');
  });
});

describe('a stat sheet and its form', () => {
  it('saves numbers as numbers and blanks as null', () => {
    const fields = statblockFieldsFromForm({ ...emptyMonsterForm(), name: 'Wolf', armor_class: '13', hit_points: ' 11 ', str: 'x', speed: '' });
    expect(fields).toMatchObject({ name: 'Wolf', armor_class: 13, hit_points: 11, str: null, speed: null, creature_type: 'monstrosity' });
  });

  it('round-trips a saved sheet through the form', () => {
    const sheet = {
      ...statblockFieldsFromForm({ ...emptyMonsterForm(), name: 'Ghoul', creature_type: 'undead', challenge_rating: '1', armor_class: '12', hit_points: '22', dex: '15', senses: 'darkvision 60 ft.' }),
      id: 's1', sort_order: 3,
    } as MonsterStatblock;
    expect(statblockFieldsFromForm(formFromStatblock(sheet))).toEqual(statblockFieldsFromForm(formFromStatblock({ ...sheet })));
    expect(formFromStatblock(sheet)).toMatchObject({ name: 'Ghoul', armor_class: '12', dex: '15', con: '', senses: 'darkvision 60 ft.' });
  });

  it('keeps the spells, cleaned, and saves none as null', () => {
    expect(statblockFieldsFromForm(emptyMonsterForm()).spellcasting).toBeNull();
    const form = parsedToMonsterForm({ name: 'Acolyte', spellcasting: { ability: 'Wisdom', save_dc: 12, slots: { 1: 3 }, spells: [{ name: 'Sacred Flame', level: 0 }, { name: 'Bless', level: 1 }] } });
    const fields = statblockFieldsFromForm(form);
    expect(fields.spellcasting).toMatchObject({ ability: 'wis', save_dc: 12, slots: [{ level: 1, max: 3, used: 0 }] });
    expect(formFromStatblock({ ...fields, id: 's', sort_order: 0 } as MonsterStatblock).spellcasting?.spells.map(x => x.name)).toEqual(['Sacred Flame', 'Bless']);
  });
});
