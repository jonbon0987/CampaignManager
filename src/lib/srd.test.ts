import { describe, it, expect } from 'vitest';
import { CR_XP } from './encounterScaling';
import {
  baseType, filterItems, filterMonsters, filterSpells, findSrdItem, findSrdSpell, loadSrdItems, loadSrdMonsters, loadSrdSpells,
  freeSheetName, sheetEdition, sheetNamed, spellLine, srdSheetNote, srdToItem, srdToNpcSheet, srdToSheetSpell, srdToStatblock, srdToTableEntry,
  worldEdition, type SrdItem, type SrdMonster, type SrdSpell,
} from './srd';

const goblin: SrdMonster = {
  id: 'goblin', name: 'Goblin', size: 'Small', type: 'humanoid', subtype: 'goblinoid', alignment: 'neutral evil',
  cr: '1/4', xp: 50, ac: 15, acNote: 'leather armor, shield', hp: 7, hitDice: '2d6', speed: '30 ft.',
  str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8, skills: 'Stealth +6',
  senses: 'darkvision 60 ft., passive Perception 9', languages: 'Common, Goblin',
  text: 'Actions\nScimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.',
};
const rats = { ...goblin, id: 'swarm-of-rats', name: 'Swarm of Rats', type: 'swarm of tiny beasts', subtype: undefined, cr: '1/4', vulnerabilities: 'fire' };
const dragon = { ...goblin, id: 'adult-red-dragon', name: 'Adult Red Dragon', type: 'dragon', subtype: undefined, cr: '17' };

describe('SRD monsters', () => {
  it('files swarms under their creature type', () => {
    expect(baseType('swarm of tiny beasts')).toBe('beast');
    expect(baseType('swarm of tiny undead')).toBe('undead');
    expect(baseType('dragon')).toBe('dragon');
    expect(baseType('mystery')).toBe('other');
  });

  it('filters by name, type and a CR range', () => {
    const all = [goblin, rats, dragon];
    expect(filterMonsters(all, { q: 'gob' }).map(m => m.id)).toEqual(['goblin']);
    expect(filterMonsters(all, { type: 'beast' }).map(m => m.id)).toEqual(['swarm-of-rats']);
    expect(filterMonsters(all, { minCr: '1' }).map(m => m.id)).toEqual(['adult-red-dragon']);
    expect(filterMonsters(all, { maxCr: '1/2' }).map(m => m.id)).toEqual(['goblin', 'swarm-of-rats']);
  });

  it('becomes a stat sheet with the type line, vulnerabilities and a source tag', () => {
    const s = srdToStatblock(goblin, '2014');
    expect(s).toMatchObject({ name: 'Goblin', creature_type: 'humanoid', challenge_rating: '1/4', armor_class: 15, ac_descriptor: 'leather armor, shield', hit_points: 7, skills: 'Stealth +6', saving_throws: null });
    expect(s.content).toMatch(/^Small humanoid \(goblinoid\), neutral evil\n\nActions\nScimitar/);
    expect(s.tags).toBe('SRD 5.1, small, goblinoid');
    const r = srdToStatblock(rats, '2024');
    expect(r.creature_type).toBe('beast');
    expect(r.content).toContain('Damage Vulnerabilities: fire\n\nActions');
    expect(r.tags).toBe('SRD 5.2.1, small');
    expect(s.spellcasting).toBeNull();
  });

  it('turns a caster’s spell lists into spells to tick off', () => {
    const mage = srdToStatblock({ ...goblin, name: 'Mage', text: 'Actions\nSpellcasting. The mage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 14):\nAt will: Light\n1/Day each: Fly' }, '2024');
    expect(mage.spellcasting?.spells.map(x => [x.name, x.uses])).toEqual([['Light', null], ['Fly', 1]]);
    expect(mage.spellcasting?.save_dc).toBe(14);
    expect(mage.content).toContain('(spell save DC 14).');
    expect(mage.content).not.toContain('1/Day each');
  });
});

describe('SRD items', () => {
  const cloak: SrdItem = { id: 'cloak-of-elvenkind', name: 'Cloak of Elvenkind', type: 'wondrous', rarity: 'uncommon', rarityText: 'Uncommon', attunement: true, line: 'Wondrous item, uncommon (requires attunement)', text: 'While you wear this cloak…' };
  const staff: SrdItem = { ...cloak, id: 'staff-of-power', name: 'Staff of Power', type: 'staff', rarity: 'very_rare', attunementNote: 'by a sorcerer, warlock, or wizard', line: 'Staff, very rare (requires attunement by a sorcerer, warlock, or wizard)' };

  it('filters by name, type and rarity', () => {
    expect(filterItems([cloak, staff], { q: 'elven' }).map(i => i.id)).toEqual(['cloak-of-elvenkind']);
    expect(filterItems([cloak, staff], { type: 'staff' }).map(i => i.id)).toEqual(['staff-of-power']);
    expect(filterItems([cloak, staff], { rarity: 'uncommon' }).map(i => i.id)).toEqual(['cloak-of-elvenkind']);
  });

  it('becomes an item with its first line leading the description', () => {
    expect(srdToItem(staff)).toMatchObject({ name: 'Staff of Power', item_type: 'staff', rarity: 'very_rare', attunement: true, attunement_note: 'by a sorcerer, warlock, or wizard', value: null });
    expect(srdToItem(cloak).description).toBe('Wondrous item, uncommon (requires attunement)\n\nWhile you wear this cloak…');
  });
});

describe('SRD spells', () => {
  const fireball: SrdSpell = {
    id: 'fireball', name: 'Fireball', level: 3, school: 'Evocation', castingTime: '1 action', range: '150 feet',
    components: 'V, S, M (a tiny ball of bat guano and sulfur)', duration: 'Instantaneous', concentration: false, ritual: false,
    classes: ['Sorcerer', 'Wizard'], text: 'A bright streak flashes…', higher: 'The damage increases by 1d6…',
  };
  const light: SrdSpell = { ...fireball, id: 'light', name: 'Light', level: 0, classes: ['Bard', 'Cleric'], higher: undefined };
  const detect: SrdSpell = { ...fireball, id: 'detect-magic', name: 'Detect Magic', level: 1, school: 'Divination', ritual: true, concentration: true };
  const conjure: SrdSpell = { ...fireball, id: 'conjure-elemental', name: 'Conjure Elemental', level: 5, school: 'Conjuration' };

  it('filters by name, level, class and school', () => {
    const all = [fireball, light, detect];
    expect(filterSpells(all, { q: 'fire' }).map(s => s.id)).toEqual(['fireball']);
    expect(filterSpells(all, { level: 0 }).map(s => s.id)).toEqual(['light']);
    expect(filterSpells(all, { cls: 'Cleric' }).map(s => s.id)).toEqual(['light']);
    expect(filterSpells(all, { school: 'Divination' }).map(s => s.id)).toEqual(['detect-magic']);
  });

  it('says its level and school as the book does', () => {
    expect(spellLine(fireball)).toBe('3rd-level evocation');
    expect(spellLine(light)).toBe('Evocation cantrip');
    expect(spellLine(detect)).toBe('1st-level divination (ritual)');
  });

  it('is found by the name a sheet gives it, notes and case aside', () => {
    const all = [fireball, conjure];
    expect(findSrdSpell(all, 'fireball')?.id).toBe('fireball');
    expect(findSrdSpell(all, 'Conjure Elemental (air elemental only)')?.id).toBe('conjure-elemental');
    expect(findSrdSpell(all, 'Fireball*')?.id).toBe('fireball');
    expect(findSrdSpell(all, 'Eldritch Blast')).toBeNull();
  });

  it('joins a sheet at its level, with no uses of its own', () => {
    expect(srdToSheetSpell(fireball)).toMatchObject({ name: 'Fireball', level: 3, uses: null, used: 0 });
  });
});

describe('SRD equipment and the rest', () => {
  const sword: SrdItem = {
    id: 'longsword', name: 'Longsword', type: 'weapon', rarity: null, rarityText: '', attunement: false,
    line: 'Martial melee weapon', text: '- **Damage:** 1d8 slashing', cost: '15 gp', weight: '3 lb.',
  };
  const flame: SrdItem = { ...sword, id: 'flame-tongue', name: 'Flame Tongue', rarity: 'rare', rarityText: 'Rare', attunement: true, line: 'Weapon (any sword), rare (requires attunement)', text: 'You can use a bonus action…', cost: undefined };

  it('keeps equipment’s cost as the item’s value', () => {
    expect(srdToItem(sword)).toMatchObject({ name: 'Longsword', item_type: 'weapon', rarity: null, value: '15 gp' });
    expect(srdToItem(sword).description).toBe('Martial melee weapon\n\n- **Damage:** 1d8 slashing');
  });

  it('filters equipment by its kind', () => {
    expect(filterItems([sword, flame], { kind: 'Martial melee weapon' }).map(i => i.id)).toEqual(['longsword']);
  });

  it('finds an item by name, for giving one', () => {
    expect(findSrdItem([sword, flame], ' flame tongue ')?.id).toBe('flame-tongue');
    expect(findSrdItem([sword], 'Vorpal Sword')).toBeNull();
  });

  it('fills a magic-item table row, on the table’s rarity scale', () => {
    expect(srdToTableEntry(flame)).toEqual({ name: 'Flame Tongue', itemType: 'Weapon (any sword)', attunement: true, itemText: 'You can use a bonus action…', rarity: 'rare' });
    expect(srdToTableEntry({ ...flame, rarity: 'very_rare' }).rarity).toBe('veryrare');
    expect(srdToTableEntry({ ...flame, rarity: 'legendary' }).rarity).toBe('veryrare');
  });

  it('gives an NPC its own copy of a creature’s sheet, under the NPC’s name', () => {
    expect(srdToNpcSheet(goblin, '2014', 'Snik')).toMatchObject({ name: 'Snik', challenge_rating: '1/4', hit_points: 7 });
    expect(srdToNpcSheet(goblin, '2014', '  ').name).toBe('Goblin');
    // A sheet of that name already: the copy gets one of its own, so the name still finds one sheet.
    expect(srdToNpcSheet(goblin, '2014', 'Snik', [{ name: 'snik' }]).name).toBe('Snik (2)');
    expect(freeSheetName('Goblin', [{ name: 'Goblin' }, { name: 'Goblin (2)' }, { name: 'Ogre' }])).toBe('Goblin (3)');
    expect(freeSheetName('Goblin', [{ name: 'Goblin Boss' }])).toBe('Goblin');
  });

  it('runs an SRD creature from the sheet of that name if there is one', () => {
    const sheets = [{ name: ' goblin ' }, { name: 'Ogre' }];
    expect(sheetNamed(sheets, 'Goblin')).toBe(sheets[0]);
    expect(srdSheetNote(sheets, 'Goblin')).toBe('Uses your Goblin stat sheet.');
    expect(srdSheetNote(sheets, 'Wolf')).toBe('Also adds Wolf to your stat sheets, to run it from.');
  });

  it('knows a copied sheet’s SRD by its tag, and a world’s edition by its campaigns', () => {
    expect(sheetEdition({ tags: 'SRD 5.2.1, small, goblinoid' })).toBe('2024');
    expect(sheetEdition({ tags: 'SRD 5.1' })).toBe('2014');
    expect(sheetEdition({ tags: 'boss' })).toBeNull();
    expect(worldEdition(['2024', '2024', null])).toBe('2024');
    expect(worldEdition(['2024', '2014'])).toBe('2014');
    expect(worldEdition([])).toBe('2014');
  });
});

describe('SRD data', () => {
  it('loads both editions, with every CR rateable and every type a stat sheet type', async () => {
    for (const ed of ['2014', '2024'] as const) {
      const [monsters, items] = await Promise.all([loadSrdMonsters(ed), loadSrdItems(ed)]);
      expect(monsters.length).toBeGreaterThan(300);
      expect(items.length).toBeGreaterThan(250);
      expect(monsters.filter(m => baseType(m.type) === 'other')).toEqual([]);
      expect(monsters.filter(m => CR_XP[m.cr] == null).map(m => m.name)).toEqual([]);
      expect(monsters.find(m => m.name.startsWith('Goblin'))).toBeTruthy();
    }
  });

  it('loads spells and equipment for both editions, each spell with a school and its text', async () => {
    for (const ed of ['2014', '2024'] as const) {
      const [spells, gear] = await Promise.all([loadSrdSpells(ed), loadSrdItems(ed, 'equipment')]);
      expect(spells.length).toBeGreaterThan(300);
      expect(gear.length).toBeGreaterThan(150);
      expect(spells.filter(s => !s.school || !s.text || s.level < 0 || s.level > 9).map(s => s.name)).toEqual([]);
      expect(spells.find(s => s.name === 'Fireball')).toMatchObject({ level: 3, school: 'Evocation' });
      expect(spells.find(s => s.name === 'Bless')?.duration).toBe('Concentration, up to 1 minute');
      expect(gear.find(i => i.name === 'Longsword')).toMatchObject({ type: 'weapon', cost: '15 gp', rarity: null });
      expect(gear.find(i => i.name === 'Chain Mail')?.text).toContain('**Armor Class:** 16');
      expect(new Set(gear.map(i => i.type))).toEqual(new Set(ed === '2014' ? ['weapon', 'armor', 'gear'] : ['weapon', 'armor', 'gear', 'potion']));
    }
  });

  it('files 2024’s rods and scrolls as rods and scrolls, with rarity in the first line', async () => {
    const items = await loadSrdItems('2024');
    expect(items.find(i => i.name === 'Immovable Rod')).toMatchObject({ type: 'rod', line: 'Rod, Uncommon' });
    expect(items.find(i => i.name === 'Spell Scroll')?.type).toBe('scroll');
    expect(items.find(i => i.name === 'Cloak of Protection')?.line).toBe('Wondrous Item, Uncommon (Requires Attunement)');
  });
});
