import { describe, it, expect } from 'vitest';
import {
  castingLine, normalizeSpellcasting, restoreAll, spellcastingFromText, spellGroups, spellLines, spendSlot, spendSpell,
  titleSpell, withSpentFrom, type Spellcasting,
} from './spellcasting';

const mage = (): Spellcasting => ({
  ability: 'int', save_dc: 14, attack: 6,
  slots: [{ level: 1, max: 4, used: 0 }, { level: 3, max: 3, used: 0 }],
  spells: [
    { id: 'a', name: 'Fire Bolt', level: 0, uses: null, used: 0 },
    { id: 'b', name: 'Shield', level: 1, uses: null, used: 0 },
    { id: 'c', name: 'Fireball', level: 3, uses: null, used: 0 },
    { id: 'd', name: 'Misty Step', level: 2, uses: null, used: 0 },
    { id: 'e', name: 'Cone of Cold', level: 5, uses: 1, used: 0 },
  ],
});

describe('normalizeSpellcasting', () => {
  it('is null for nothing', () => {
    expect(normalizeSpellcasting(null)).toBeNull();
    expect(normalizeSpellcasting({})).toBeNull();
    expect(normalizeSpellcasting({ spells: [], slots: {} })).toBeNull();
    expect(normalizeSpellcasting('fireball')).toBeNull();
  });

  it('cleans what the assistant writes', () => {
    const sc = normalizeSpellcasting({
      ability: 'Intelligence', save_dc: '14', attack: '+6',
      slots: { 1: 4, 2: { max: 3, used: 5 }, 10: 2, 3: 0 },
      spells: [{ name: ' Fire Bolt ', level: 0 }, { name: 'Fireball', level: 3, per_day: 2, used: 9 }, { name: '' }, 'Light'],
    })!;
    expect(sc.ability).toBe('int');
    expect(sc.save_dc).toBe(14);
    expect(sc.attack).toBe(6);
    expect(sc.slots).toEqual([{ level: 1, max: 4, used: 0 }, { level: 2, max: 3, used: 3 }]);
    expect(sc.spells.map(s => [s.name, s.level, s.uses, s.used])).toEqual([
      ['Fire Bolt', 0, null, 0], ['Fireball', 3, 2, 2], ['Light', null, null, 0],
    ]);
  });

  it('gives each spell its own id', () => {
    const sc = normalizeSpellcasting({ spells: [{ id: 'x', name: 'A' }, { id: 'x', name: 'B' }, { name: 'C' }] })!;
    expect(new Set(sc.spells.map(s => s.id)).size).toBe(3);
    expect(sc.spells[0].id).toBe('x');
  });
});

describe('spell groups and uses', () => {
  it('sorts spells into cantrips, at will, slots and their own uses', () => {
    const g = spellGroups(mage());
    expect(g.cantrips.map(s => s.name)).toEqual(['Fire Bolt']);
    expect(g.atWill.map(s => s.name)).toEqual(['Misty Step']);
    expect(g.slotted.map(x => [x.slot.level, x.spells.map(s => s.name)])).toEqual([[1, ['Shield']], [3, ['Fireball']]]);
    expect(g.limited.map(s => s.name)).toEqual(['Cone of Cold']);
  });

  it('ticks uses and slots off within bounds, and a long rest restores them', () => {
    let sc = spendSpell(mage(), 'e', 5);
    sc = spendSlot(sc, 1, 2);
    sc = spendSlot(sc, 3, -1);
    expect(sc.spells.find(s => s.id === 'e')!.used).toBe(1);
    expect(sc.slots.map(s => s.used)).toEqual([2, 0]);
    expect(spendSpell(sc, 'b', 1).spells.find(s => s.id === 'b')!.used).toBe(0); // no uses of its own
    const rested = restoreAll(sc);
    expect(rested.slots.every(s => s.used === 0) && rested.spells.every(s => s.used === 0)).toBe(true);
  });

  it('keeps ticks made at the table when the editor saves', () => {
    const atTable = spendSlot(spendSpell(mage(), 'e', 1), 1, 3);
    const edited = { ...mage(), slots: [{ level: 1, max: 2, used: 0 }], spells: [...mage().spells, { id: 'f', name: 'Fly', level: 3, uses: 2, used: 0 }] };
    const saved = withSpentFrom(edited, atTable)!;
    expect(saved.slots).toEqual([{ level: 1, max: 2, used: 2 }]);
    expect(saved.spells.find(s => s.id === 'e')!.used).toBe(1);
    expect(saved.spells.find(s => s.id === 'f')!.used).toBe(0);
  });

  it('writes the spells as plain lines', () => {
    expect(castingLine(mage())).toBe('Intelligence · spell save DC 14 · +6 to hit with spell attacks');
    expect(spellLines(mage())).toEqual([
      'Cantrips (at will): Fire Bolt',
      'At will: Misty Step',
      '1st level (4 slots): Shield',
      '3rd level (3 slots): Fireball',
      'Cone of Cold (5th level): 1/day',
    ]);
  });
});

describe('spellcastingFromText', () => {
  it('reads an SRD 5.1 caster’s slots and leaves the rest of the trait', () => {
    const text = [
      'Traits',
      'Spellcasting. The mage is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The mage has the following wizard spells prepared:',
      '',
      '- Cantrips (at will): fire bolt, light',
      '- 1st level (4 slots): detect magic, mage armor*',
      '- 3rd level (3 slots): counterspell, fireball',
      '* The mage casts mage armor on itself before combat.',
      '',
      'Actions',
      'Dagger. +5 to hit.',
    ].join('\n');
    const { content, spellcasting } = spellcastingFromText(text);
    expect(content).toBe([
      'Traits',
      'Spellcasting. The mage is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The mage has the following wizard spells prepared.',
      '* The mage casts mage armor on itself before combat.',
      '',
      'Actions',
      'Dagger. +5 to hit.',
    ].join('\n'));
    expect(spellcasting!.ability).toBe('int');
    expect(spellcasting!.save_dc).toBe(14);
    expect(spellcasting!.attack).toBe(6);
    expect(spellcasting!.slots).toEqual([{ level: 1, max: 4, used: 0 }, { level: 3, max: 3, used: 0 }]);
    expect(spellcasting!.spells.map(s => [s.name, s.level])).toEqual([
      ['Fire Bolt', 0], ['Light', 0], ['Detect Magic', 1], ['Mage Armor*', 1], ['Counterspell', 3], ['Fireball', 3],
    ]);
  });

  it('reads per-day spells, 2014 innate and 2024 style', () => {
    const innate = spellcastingFromText('Innate Spellcasting. The djinni’s innate spellcasting ability is Charisma (spell save DC 17, +9 to hit with spell attacks). It can innately cast the following spells:\n\nAt will: detect evil and good, thunderwave\n3/day each: create food and water (can create wine instead of water), tongues\n\nActions').spellcasting!;
    expect(innate.ability).toBe('cha');
    expect(innate.spells.map(s => [s.name, s.uses])).toEqual([
      ['Detect Evil and Good', null], ['Thunderwave', null], ['Create Food and Water (can create wine instead of water)', 3], ['Tongues', 3],
    ]);
    const modern = spellcastingFromText('Actions\nSpellcasting. The mage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 14):\nAt will: Detect Magic, Light\n2/Day each: Fireball, Invisibility\n\nBonus Actions');
    expect(modern.content).toBe('Actions\nSpellcasting. The mage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 14).\n\nBonus Actions');
    expect(modern.spellcasting!.spells.map(s => [s.name, s.uses])).toEqual([['Detect Magic', null], ['Light', null], ['Fireball', 2], ['Invisibility', 2]]);
    expect(modern.spellcasting!.attack).toBeNull();
  });

  it('leaves text without spell lists alone', () => {
    const text = 'Spellcasting (Recharge 4–6). The pit fiend casts Fireball twice.';
    expect(spellcastingFromText(text)).toEqual({ content: text, spellcasting: null });
  });

  it('title-cases lower-case spell names only', () => {
    expect(titleSpell('protection from evil and good')).toBe('Protection from Evil and Good');
    expect(titleSpell('Power Word Kill')).toBe('Power Word Kill');
  });
});
