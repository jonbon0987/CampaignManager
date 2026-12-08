import { describe, it, expect } from 'vitest';
import { casterFromSheet, casterLine, tailorSpell, tailorSpellText, type Caster } from './spellTailor';
import type { MonsterStatblock } from './database.types';

const mage: Caster = { ability: 'int', mod: 3, dc: 14, attack: 6, prof: 3, level: 9 };
const sheet = (over: Partial<MonsterStatblock> = {}) => ({
  int: 17, wis: 12, cha: 11, challenge_rating: '6',
  content: '***Spellcasting.*** The mage is a 9th-level spellcaster.',
  spellcasting: { ability: 'int', save_dc: 14, attack: 6, slots: [], spells: [] },
  ...over,
}) as MonsterStatblock;

describe('what a sheet casts with', () => {
  it('reads its DC, to-hit, ability and spellcaster level', () => {
    expect(casterFromSheet(sheet())).toEqual(mage);
  });
  it('works the DC and to-hit out from the ability score and CR when they are blank', () => {
    const c = casterFromSheet(sheet({ cha: 18, challenge_rating: '10', content: '',
      spellcasting: { ability: 'cha', save_dc: null, attack: null, slots: [], spells: [] } as never }));
    expect(c).toEqual({ ability: 'cha', mod: 4, dc: 16, attack: 8, prof: 4, level: null });
  });
  it('has nothing to go on without a spellcasting ability, DC or level', () => {
    expect(casterFromSheet(sheet({ content: '', spellcasting: null }))).toBeNull();
  });
  it('sums it up in a line', () => {
    expect(casterLine(mage)).toBe('spell save DC 14 · +6 to hit · Intelligence +3 · 9th-level spellcaster');
    expect(casterLine({ ...mage, attack: null, mod: null, level: null })).toBe('spell save DC 14 · Intelligence');
  });
  it('names only what a spell uses: a save spell has a DC and no to-hit', () => {
    const line = (text: string) => casterLine(mage, tailorSpell(text, mage).uses);
    expect(line('Each creature makes a Dexterity saving throw, taking 8d6 Fire damage.')).toBe('spell save DC 14');
    expect(line('Make a ranged spell attack. The damage increases when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).'))
      .toBe('+6 to hit · 9th-level spellcaster');
    expect(line('It regains 1d8 + your spellcasting ability modifier.')).toBe('Intelligence +3');
    expect(line('make an ability check using your spellcasting ability.')).toBe('Intelligence +3');
    expect(line('Add your proficiency bonus.')).toBe('proficiency bonus +3');
    expect(line('You and your gear float, and only the dice decide: roll 1d4.')).toBe('');
  });
});

describe('a spell’s text as the sheet casts it', () => {
  it('gives the save DC after a saving throw, and dice to roll', () => {
    const t = tailorSpellText('Each creature must make a dexterity saving throw. A target takes 8d6 fire damage.', mage);
    expect(t).toContain('a dexterity saving throw [DC 14](#sbt-p-value "Its spell save DC").');
    expect(t).toContain('[8d6](#sbt-dice "Roll it") fire damage');
  });
  it('gives the save DC after another saving throw too', () => {
    expect(tailorSpellText('The target can make another wisdom saving throw.', mage)).toContain('another wisdom saving throw [DC 14](#sbt-p-value');
  });
  it('leaves a save that names its own DC alone, but fills in that DC', () => {
    const t = tailorSpellText('It makes a Wisdom saving throw against your spell save DC.', mage);
    expect(t).toBe('It makes a Wisdom saving throw against your spell save DC [14](#sbt-p-value "Its spell save DC").');
    expect(tailorSpellText('It must succeed on a DC 15 Intelligence saving throw.', mage)).toBe('It must succeed on a DC 15 Intelligence saving throw.');
  });
  it('gives the to-hit after a spell attack', () => {
    expect(tailorSpellText('Make a ranged spell attack against the target.', mage))
      .toBe('Make a ranged spell attack [+6 to hit](#sbt-p-attack "Its spell attack") against the target.');
    expect(tailorSpellText('Bonus equals your spell attack modifier.', mage)).toContain(' [+6](#sbt-p-attack');
  });
  it('adds the modifier to dice that add it', () => {
    expect(tailorSpellText('It regains 1d8 + your spellcasting ability modifier.', mage))
      .toBe('It regains 1d8 + your spellcasting ability modifier [1d8 + 3](#sbt-p-dice "With its modifier").');
    expect(tailorSpellText('Hit Points equal to 2d8 plus your spellcasting ability modifier.', { ...mage, mod: -1 }))
      .toContain('[2d8 - 1](#sbt-p-dice');
    // Without a modifier the dice still roll.
    expect(tailorSpellText('It regains 1d8 + your spellcasting ability modifier.', { ...mage, mod: null }))
      .toBe('It regains [1d8](#sbt-dice "Roll it") + your spellcasting ability modifier.');
  });
  it('names the ability for a check, and the proficiency bonus', () => {
    expect(tailorSpellText('make an ability check using your spellcasting ability.', mage))
      .toBe('make an ability check using your spellcasting ability [Intelligence +3](#sbt-p-check "Its spellcasting ability").');
    expect(tailorSpellText('Add your proficiency bonus.', mage)).toContain('bonus [+3](#sbt-p-value "Its proficiency bonus").');
  });
  it('leaves out what the sheet doesn’t say', () => {
    const none: Caster = { ability: null, mod: null, dc: null, attack: null, prof: null, level: null };
    expect(tailorSpellText('Make a dexterity saving throw. Make a melee spell attack.', none))
      .toBe('Make a dexterity saving throw. Make a melee spell attack.');
  });
  it('gives a cantrip’s damage at the caster’s level', () => {
    const t = tailorSpellText('It takes 1d10. This spell’s damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10).', mage);
    expect(t).toMatch(/17th level \[4d10\]\(#sbt-p-dice "Roll it"\)\. \(its 9th level: \[2d10\]\(#sbt-dice "Its cantrip damage"\)\)$/);
    const low = tailorSpellText('The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).', { ...mage, level: 3 });
    expect(low).toMatch(/\(its 3rd level: no increase yet\)$/);
    const high = tailorSpellText('The damage increases by 1d10 when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).', { ...mage, level: 18 });
    expect(high).toContain('its 18th level: [4d10]');
  });
  it('counts Eldritch Blast’s beams at the caster’s level', () => {
    const t = tailorSpellText('The spell creates two beams at level 5, three beams at level 11, and four beams at level 17. Make a separate attack roll for each beam.', { ...mage, level: 11 });
    expect(t).toContain('level 17. (its 11th level: [three beams](#sbt-value "Its beams")) Make');
  });
  it('says nothing about a cantrip’s level when the sheet doesn’t give one', () => {
    expect(tailorSpellText('when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10).', { ...mage, level: null }))
      .not.toContain('its ');
  });
});
