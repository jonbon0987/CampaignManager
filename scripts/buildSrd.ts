/**
 * Builds the app's SRD library (src/data/srd/*.json) from the 5e-bits
 * database's monster, magic item, spell and equipment files, trimmed to what a
 * stat sheet, an item and a spell card hold.
 *
 *   npx tsx scripts/buildSrd.ts <dir>
 *
 * <dir> holds <edition>-Monsters.json, <edition>-Magic-Items.json,
 * <edition>-Spells.json and <edition>-Equipment.json for 2014 and 2024,
 * downloaded from
 * https://github.com/5e-bits/5e-srd-api/tree/main/packages/5e-database/src/<edition>/en
 * (5e-SRD-Monsters.json, 5e-SRD-Magic-Items.json, 5e-SRD-Spells.json,
 * 5e-SRD-Equipment.json). See src/data/srd/NOTICE.md for the licences.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

type Json = Record<string, unknown>;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'srd');

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const names = (v: unknown) => list(v).map(x => (typeof x === 'string' ? x : str((x as Json).name))).filter(Boolean).join(', ');
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

function cr(n: unknown): string {
  const v = Number(n);
  return v === 0.125 ? '1/8' : v === 0.25 ? '1/4' : v === 0.5 ? '1/2' : String(v);
}

function speed(v: unknown): string {
  const s = (v ?? {}) as Json;
  const parts = Object.entries(s)
    .filter(([k]) => k !== 'hover')
    .map(([k, val]) => (k === 'walk' ? str(val) : `${k} ${str(val)}`));
  return parts.join(', ') + (s.hover ? ' (hover)' : '');
}

function senses(v: unknown): string {
  return Object.entries((v ?? {}) as Json)
    .map(([k, val]) => (k === 'passive_perception' ? `passive Perception ${val}` : `${k.replace(/_/g, ' ')} ${str(val)}`))
    .join(', ');
}

/** Saving throws and skills, from the proficiency list: "Dex +5", "Stealth +6". */
function proficiencies(v: unknown, kind: 'Saving Throw' | 'Skill'): string {
  return list(v).flatMap(p => {
    const { value, proficiency } = p as { value: number; proficiency: Json };
    const name = str(proficiency?.name);
    if (!name.startsWith(`${kind}: `)) return [];
    const what = name.slice(kind.length + 2);
    return [`${kind === 'Saving Throw' ? what[0] + what.slice(1).toLowerCase() : what} ${signed(value)}`];
  }).join(', ');
}

function armor(v: unknown): { ac: number | null; note: string } {
  const a = list(v)[0] as Json | undefined;
  if (!a) return { ac: null, note: '' };
  const type = str(a.type);
  const note = type === 'natural' ? 'natural armor'
    : type === 'armor' ? names(a.armor).toLowerCase()
    : type === 'spell' || type === 'condition' ? str(a.desc) || type
    : '';
  return { ac: typeof a.value === 'number' ? a.value : null, note };
}

/** "(Recharge 5–6)", "(3/Day)", as a stat block prints an ability's limit. */
function usage(v: unknown): string {
  const u = (v ?? {}) as Json;
  if (u.type === 'recharge on roll') return Number(u.min_value) >= 6 ? ' (Recharge 6)' : ` (Recharge ${u.min_value}–6)`;
  if (u.type === 'per day') return ` (${u.times}/Day)`;
  if (u.type === 'recharge after rest') return ` (Recharges after a ${list(u.rest_types).map(str).join(' or ')} Rest)`;
  return '';
}

/**
 * The 2024 data keeps a creature's spells apart from the text, which ends in a
 * colon; they're added back as the stat block prints them. (2014 text has them.)
 */
function spells(e: Json): string {
  const sc = e.spellcasting as Json | undefined;
  if (!sc || !str(e.desc).trim().endsWith(':')) return '';
  const groups = new Map<string, string[]>();
  for (const s of list(sc.spells) as Json[]) {
    const u = (s.usage ?? {}) as Json;
    const key = u.type === 'per day' ? `${u.times}/Day each` : 'At will';
    groups.set(key, [...(groups.get(key) ?? []), str(s.name)]);
  }
  return [...groups].map(([k, v]) => `\n${k}: ${v.join(', ')}`).join('');
}

/** Traits, actions and the rest as plain text, one block per heading. */
function blocks(m: Json): string {
  const section = (title: string, v: unknown, lead?: string) => {
    const entries = list(v) as Json[];
    if (!entries.length) return '';
    return [title, ...(lead ? [lead] : []), ...entries.map(e => `${str(e.name)}${usage(e.usage)}. ${str(e.desc)}${spells(e)}`)].join('\n');
  };
  return [
    section('Traits', m.special_abilities),
    section('Actions', m.actions),
    section('Bonus Actions', m.bonus_actions),
    section('Reactions', m.reactions),
    section('Legendary Actions', m.legendary_actions, str(m.legendary_desc) || undefined),
  ].filter(Boolean).join('\n\n');
}

function monster(m: Json) {
  const { ac, note } = armor(m.armor_class);
  return {
    id: str(m.index),
    name: str(m.name),
    size: str(m.size),
    type: str(m.type).toLowerCase(),
    subtype: str(m.subtype) || undefined,
    alignment: str(m.alignment),
    cr: cr(m.challenge_rating),
    xp: Number(m.xp) || 0,
    ac,
    acNote: note || undefined,
    hp: Number(m.hit_points) || null,
    hitDice: str(m.hit_points_roll) || str(m.hit_dice),
    speed: speed(m.speed),
    str: m.strength, dex: m.dexterity, con: m.constitution, int: m.intelligence, wis: m.wisdom, cha: m.charisma,
    saves: proficiencies(m.proficiencies, 'Saving Throw') || undefined,
    skills: proficiencies(m.proficiencies, 'Skill') || undefined,
    vulnerabilities: names(m.damage_vulnerabilities) || undefined,
    resistances: names(m.damage_resistances) || undefined,
    immunities: names(m.damage_immunities) || undefined,
    conditionImmunities: names(m.condition_immunities) || undefined,
    senses: senses(m.senses),
    languages: str(m.languages),
    text: blocks(m),
  };
}

const ITEM_TYPE: [RegExp, string][] = [
  [/^wondrous/i, 'wondrous'], [/^potion/i, 'potion'], [/^ring/i, 'ring'], [/^(weapon|ammunition)/i, 'weapon'],
  [/^armor/i, 'armor'], [/^wand/i, 'wand'], [/^staff/i, 'staff'], [/^scroll/i, 'scroll'], [/^rod/i, 'rod'],
];
const RARITY: [RegExp, string][] = [
  [/^very rare/i, 'very_rare'], [/^uncommon/i, 'uncommon'], [/^common/i, 'common'], [/^rare/i, 'rare'],
  [/^legendary/i, 'legendary'], [/^artifact/i, 'artifact'],
];

/** Paragraphs apart, but a table's rows kept together so it stays a Markdown table. */
function paragraphs(lines: string[]): string {
  return lines.reduce((out, l, i) => {
    if (i === 0) return l;
    const row = (s: string) => s.trimStart().startsWith('|');
    return out + (row(l) && row(lines[i - 1]) ? '\n' : '\n\n') + l;
  }, '');
}

const typeOf = (s: string) => ITEM_TYPE.find(([re]) => re.test(s))?.[1];

function item(i: Json) {
  const desc = list(i.desc).map(str);
  const category = str((i.equipment_category as Json)?.name);
  const rarityText = str((i.rarity as Json)?.name);
  // 2024's first line is only the kind ("Rod"); it gets the rarity and attunement the book prints after it.
  const bare = desc[0] ?? '';
  const line = bare && !/[,(]/.test(bare) && rarityText
    ? `${bare}, ${rarityText}${i.attunement === true ? ' (Requires Attunement)' : ''}`
    : bare;
  const attune = line.match(/requires attunement(?: by ([^)]+))?/i);
  return {
    id: str(i.index),
    name: str(i.name),
    // The line names the kind ("Rod", "Scroll") where 2024 files them all as wondrous items.
    type: typeOf(line) ?? typeOf(category) ?? 'other',
    // "Varies" or a range ("Uncommon (+1), Rare (+2)…") takes the first rarity named, else none.
    rarity: RARITY.find(([re]) => re.test(rarityText))?.[1] ?? null,
    rarityText,
    attunement: Boolean(attune) || i.attunement === true,
    attunementNote: attune?.[1] ? `by ${attune[1].trim()}` : undefined,
    line,
    text: paragraphs(desc.slice(1)),
  };
}

// --------------- Spells ---------------

const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const upperFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Text as paragraphs: the 2014 data's list of them, or 2024's one string with line breaks. */
function textOf(v: unknown): string {
  const lines = (Array.isArray(v) ? v.map(str) : str(v).split('\n')).flatMap(l => l.split('\n')).map(l => l.trim()).filter(Boolean);
  return paragraphs(lines);
}

/** "Concentration, up to 1 minute", whichever way the edition wrote it. */
function duration(d: string, concentration: boolean): string {
  const t = d.trim().replace(/^concentration,?\s*/i, '');
  return concentration ? `Concentration, ${lowerFirst(t)}` : upperFirst(t);
}

function spell(s: Json) {
  const material = str(s.material).trim().replace(/\.$/, '');
  const components = list(s.components).map(str).map(c => (c === 'M' && material ? `M (${lowerFirst(material)})` : c)).join(', ');
  const higher = textOf(s.higher_level);
  return {
    id: str(s.index),
    name: str(s.name),
    level: Number(s.level) || 0,
    school: str((s.school as Json)?.name),
    castingTime: upperFirst(str(s.casting_time)),
    range: upperFirst(str(s.range)),
    components,
    duration: duration(str(s.duration), s.concentration === true),
    concentration: s.concentration === true,
    ritual: s.ritual === true,
    classes: list(s.classes).map(c => str((c as Json).name)).filter(Boolean),
    text: textOf(s.desc ?? s.description),
    higher: higher || undefined,
  };
}

// --------------- Equipment ---------------

/** A category as one of its kind: "Arcane Foci" is an arcane focus. */
const SINGULAR: Record<string, string> = {
  'Standard Gear': 'Adventuring gear', 'Adventuring Gear': 'Adventuring gear', Ammunition: 'Ammunition',
  'Equipment Packs': 'Equipment pack', 'Arcane Foci': 'Arcane focus', 'Druidic Foci': 'Druidic focus',
  'Holy Symbols': 'Holy symbol', Kits: 'Kit', "Artisan's Tools": "Artisan's tools", 'Gaming Sets': 'Gaming set',
  'Musical Instrument': 'Musical instrument', 'Musical Instruments': 'Musical instrument', 'Other Tools': 'Tool',
  'Mounts and Other Animals': 'Mount', 'Tack, Harness, and Drawn Vehicles': 'Tack or drawn vehicle',
  'Waterborne Vehicles': 'Waterborne vehicle', Shield: 'Shield', Shields: 'Shield',
};
const one = (cat: string) => SINGULAR[cat] ?? cat;

function cost(e: Json): string | undefined {
  const c = e.cost as Json | undefined;
  if (!c || c.quantity == null) return undefined;
  const each = `${c.quantity} ${str(c.unit)}`;
  return Number(e.quantity) > 1 ? `${each} per ${e.quantity}` : each;
}

/** What it is, in a word or three: "Martial melee weapon", "Heavy armor", "Equipment pack". */
function gearKind(e: Json): { type: string; kind: string } {
  const cats = [str((e.equipment_category as Json)?.name), ...list(e.equipment_categories).map(c => str((c as Json).name))].filter(Boolean);
  const has = (n: string) => cats.includes(n);
  if (has('Weapon') || has('Weapons')) {
    const cr = str(e.category_range) || cats.find(c => /^(Simple|Martial) (Melee|Ranged) Weapons$/.test(c))?.replace(/s$/, '') || 'Weapon';
    return { type: 'weapon', kind: upperFirst(`${cr.replace(/ Weapon$/, '').toLowerCase()} weapon`).replace(/^Weapon weapon$/, 'Weapon') };
  }
  if (has('Armor')) {
    const ac = str(e.armor_category) || cats.find(c => /^(Light|Medium|Heavy) Armor$|^Shields?$/.test(c)) || 'Armor';
    return { type: 'armor', kind: /shield/i.test(ac) ? 'Shield' : upperFirst(`${ac.replace(/ Armor$/, '').toLowerCase()} armor`) };
  }
  if (/^potion/i.test(str(e.name))) return { type: 'potion', kind: 'Potion' };
  const sub = str((e.gear_category as Json)?.name) || str(e.tool_category) || str(e.vehicle_category)
    || cats.find(c => SINGULAR[c] && !['Adventuring Gear', 'Tools'].includes(c)) || (has('Tools') ? 'Other Tools' : cats[0] ?? '');
  return { type: 'gear', kind: one(sub) || 'Adventuring gear' };
}

const ABILITY: Record<string, string> = { STR: 'Strength', DEX: 'Dexterity', CON: 'Constitution', INT: 'Intelligence', WIS: 'Wisdom', CHA: 'Charisma' };
const ft = (r: Json | undefined) => (r && r.normal ? `${r.normal}${r.long ? `/${r.long}` : ''} ft.` : '');

function gear(e: Json) {
  const { type, kind } = gearKind(e);
  const bits: string[] = [];
  const dmg = e.damage as Json | undefined;
  if (dmg?.damage_dice) {
    const two = e.two_handed_damage as Json | undefined;
    bits.push(`**Damage:** ${str(dmg.damage_dice)} ${str((dmg.damage_type as Json)?.name).toLowerCase()}${two?.damage_dice ? ` (${str(two.damage_dice)} two-handed)` : ''}`);
  }
  const props = list(e.properties).map(p => str((p as Json).name)).filter(Boolean);
  if (props.length) bits.push(`**Properties:** ${props.join(', ')}`);
  if (type === 'weapon' && (e.weapon_range === 'Ranged' || (e.range as Json)?.long)) bits.push(`**Range:** ${ft(e.range as Json)}`);
  const thrown = ft(e.throw_range as Json);
  if (thrown && thrown !== ft(e.range as Json)) bits.push(`**Thrown:** ${thrown}`);
  if (e.mastery) bits.push(`**Mastery:** ${str((e.mastery as Json).name)}`);
  const ac = e.armor_class as Json | undefined;
  if (ac?.base != null) {
    const shield = kind === 'Shield';
    const dex = ac.dex_bonus ? ` + Dex modifier${Number(ac.max_bonus) > 0 ? ` (max ${ac.max_bonus})` : ''}` : '';
    bits.push(`**Armor Class:** ${shield ? `+${ac.base}` : `${ac.base}${dex}`}`);
  }
  if (Number(e.str_minimum) > 0) bits.push(`**Strength:** ${e.str_minimum}`);
  if (e.stealth_disadvantage === true) bits.push('**Stealth:** Disadvantage');
  if (e.don_time) bits.push(`**Don/doff:** ${str(e.don_time)} / ${str(e.doff_time)}`);
  if (e.ability) bits.push(`**Ability:** ${ABILITY[str((e.ability as Json).name)] ?? str((e.ability as Json).name)}`);
  const uses = list(e.utilize).map(u => {
    const dc = ((u as Json).dc as Json | undefined)?.dc_value;
    return `${str((u as Json).name)}${dc ? ` (DC ${dc})` : ''}`;
  });
  if (uses.length) bits.push(`**Utilize:** ${uses.join(', ')}`);
  const crafts = names(e.craft);
  if (crafts) bits.push(`**Craft:** ${crafts}`);
  const speed = e.speed as Json | undefined;
  if (speed?.quantity) bits.push(`**Speed:** ${speed.quantity} ${str(speed.unit).replace('ft/round', 'ft.').replace('mph', 'mph')}`);
  if (e.capacity) bits.push(`**Carrying capacity:** ${str(e.capacity)}`);
  const contents = list(e.contents).map(c => {
    const { item: it, quantity } = c as { item: Json; quantity: number };
    return `${str(it?.name)}${quantity > 1 ? ` ×${quantity}` : ''}`;
  }).filter(Boolean);
  if (contents.length) bits.push(`**Contents:** ${contents.join(', ')}`);
  const weight = Number(e.weight) > 0 ? `${e.weight} lb.` : undefined;
  if (weight) bits.push(`**Weight:** ${weight}`);
  const desc = textOf(e.desc ?? e.description);
  const special = textOf(e.special);
  const notes = textOf(e.notes);
  return {
    id: str(e.index),
    name: str(e.name),
    type,
    rarity: null,
    rarityText: '',
    attunement: false,
    line: kind,
    // The numbers as a list, then the rules text.
    text: [bits.map(b => `- ${b}`).join('\n'), desc, special, notes].filter(Boolean).join('\n\n'),
    cost: cost(e),
    weight,
  };
}

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: npx tsx scripts/buildSrd.ts <dir with the eight 5e-bits JSON files>');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
for (const edition of ['2014', '2024']) {
  const read = (f: string) => JSON.parse(readFileSync(join(dir, `${edition}-${f}.json`), 'utf8')) as Json[];
  const monsters = read('Monsters').map(monster).sort((a, b) => a.name.localeCompare(b.name));
  const items = read('Magic-Items').map(item).sort((a, b) => a.name.localeCompare(b.name));
  const spells = read('Spells').map(spell).sort((a, b) => a.name.localeCompare(b.name));
  const equipment = read('Equipment').map(gear).sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(join(OUT, `monsters-${edition}.json`), JSON.stringify(monsters));
  writeFileSync(join(OUT, `items-${edition}.json`), JSON.stringify(items));
  writeFileSync(join(OUT, `spells-${edition}.json`), JSON.stringify(spells));
  writeFileSync(join(OUT, `equipment-${edition}.json`), JSON.stringify(equipment));
  console.log(`✓ ${edition}: ${monsters.length} monsters, ${items.length} magic items, ${spells.length} spells, ${equipment.length} pieces of equipment`);
}
