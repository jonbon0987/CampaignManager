// The SRD library: the System Reference Document's monsters, magic items,
// spells and equipment, 2014 (SRD 5.1) and 2024 (SRD 5.2.1). Read-only; using
// an entry copies it into the campaign (a stat sheet, an item, a spell on a
// sheet), so any edit stays the DM's own. The data is built by
// scripts/buildSrd.ts (sources and licences: src/data/srd/NOTICE.md); each file
// is loaded only when something first needs it.

import type { ItemInsert, MonsterStatblock, MonsterStatblockInsert, RandomEncounterEntry, RulesEdition } from './database.types';
import { newSpellId, spellcastingFromText, type SheetSpell } from './spellcasting';

export type SrdEdition = '2014' | '2024';

export interface SrdMonster {
  id: string;
  name: string;
  size: string;
  type: string;
  subtype?: string;
  alignment: string;
  cr: string;
  xp: number;
  ac: number | null;
  acNote?: string;
  hp: number | null;
  hitDice: string;
  speed: string;
  str: number; dex: number; con: number; int: number; wis: number; cha: number;
  saves?: string;
  skills?: string;
  vulnerabilities?: string;
  resistances?: string;
  immunities?: string;
  conditionImmunities?: string;
  senses: string;
  languages: string;
  text: string;
}

/** A magic item, or a piece of equipment (no rarity, and a cost). */
export interface SrdItem {
  id: string;
  name: string;
  type: string;
  rarity: string | null;
  rarityText: string;
  attunement: boolean;
  attunementNote?: string;
  /** The item's first line: "Wondrous item, rare (requires attunement)", or equipment's kind: "Martial melee weapon". */
  line: string;
  text: string;
  /** Equipment only: "15 gp", "1 gp per 20". */
  cost?: string;
  weight?: string;
}

export interface SrdSpell {
  id: string;
  name: string;
  /** 0 for a cantrip. */
  level: number;
  school: string;
  castingTime: string;
  range: string;
  /** "V, S, M (a tiny ball of bat guano and sulfur)". */
  components: string;
  /** "Concentration, up to 1 minute". */
  duration: string;
  concentration: boolean;
  ritual: boolean;
  classes: string[];
  text: string;
  /** At higher levels (or a cantrip's upgrade). */
  higher?: string;
}

/** Magic items or everyday equipment: the two item lists the library holds. */
export type SrdItemSource = 'magic' | 'equipment';

/** The credit the CC-BY-4.0 licence asks for, shown wherever SRD material is offered. */
export const SRD_CREDIT: Record<SrdEdition, { name: string; url: string }> = {
  '2014': { name: 'System Reference Document 5.1', url: 'https://dnd.wizards.com/resources/systems-reference-document' },
  '2024': { name: 'System Reference Document 5.2.1', url: 'https://www.dndbeyond.com/srd' },
};
export const SRD_SHORT: Record<SrdEdition, string> = { '2014': 'SRD 5.1', '2024': 'SRD 5.2.1' };

// Each file becomes its own chunk, fetched the first time it's needed.
const loaders = {
  'monsters-2014': () => import('../data/srd/monsters-2014.json'),
  'monsters-2024': () => import('../data/srd/monsters-2024.json'),
  'items-2014': () => import('../data/srd/items-2014.json'),
  'items-2024': () => import('../data/srd/items-2024.json'),
  'equipment-2014': () => import('../data/srd/equipment-2014.json'),
  'equipment-2024': () => import('../data/srd/equipment-2024.json'),
  'spells-2014': () => import('../data/srd/spells-2014.json'),
  'spells-2024': () => import('../data/srd/spells-2024.json'),
} as const;
const cache = new Map<string, Promise<unknown>>();

function load<T>(key: keyof typeof loaders): Promise<T[]> {
  if (!cache.has(key)) {
    // A failed fetch isn't kept, so opening it again tries again.
    const p = loaders[key]().then(m => m.default as unknown);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key) as Promise<T[]>;
}

export const loadSrdMonsters = (edition: SrdEdition) => load<SrdMonster>(`monsters-${edition}`);
/** Magic items by default; 'equipment' for weapons, armor, gear, tools and mounts. */
export const loadSrdItems = (edition: SrdEdition, source: SrdItemSource = 'magic') =>
  load<SrdItem>(source === 'magic' ? `items-${edition}` : `equipment-${edition}`);
export const loadSrdSpells = (edition: SrdEdition) => load<SrdSpell>(`spells-${edition}`);

/** The edition a campaign plays by; null reads as 2014. */
export const srdEdition = (rules: RulesEdition | null | undefined): SrdEdition => (rules === '2024' ? '2024' : '2014');

/**
 * A world has no rules of its own: it reads as the edition most of its
 * campaigns play by, 2014 when they're split evenly or there are none.
 */
export function worldEdition(campaignEditions: (RulesEdition | null | undefined)[]): SrdEdition {
  const newer = campaignEditions.filter(e => e === '2024').length;
  return newer > campaignEditions.length - newer ? '2024' : '2014';
}

/** The SRD a stat sheet was copied from, by the tag the copy carries. */
export function sheetEdition(sheet: Pick<MonsterStatblock, 'tags'> | null | undefined): SrdEdition | null {
  const tags = (sheet?.tags ?? '').split(',').map(t => t.trim());
  return tags.includes(SRD_SHORT['2024']) ? '2024' : tags.includes(SRD_SHORT['2014']) ? '2014' : null;
}

/** CRs in order, for the filters: "0", "1/8", "1/4", "1/2", "1" … "30". */
export const CR_ORDER = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
export const crRank = (cr: string) => CR_ORDER.indexOf(cr);

export interface MonsterFilter { q?: string; type?: string; minCr?: string; maxCr?: string }

export function filterMonsters(list: SrdMonster[], f: MonsterFilter): SrdMonster[] {
  const q = f.q?.trim().toLowerCase();
  const min = f.minCr ? crRank(f.minCr) : -1;
  const max = f.maxCr ? crRank(f.maxCr) : Infinity;
  return list.filter(m => {
    if (q && !`${m.name} ${m.type} ${m.subtype ?? ''}`.toLowerCase().includes(q)) return false;
    if (f.type && baseType(m.type) !== f.type) return false;
    const r = crRank(m.cr);
    return r >= min && r <= max;
  });
}

export interface ItemFilter { q?: string; type?: string; rarity?: string; kind?: string }

export function filterItems(list: SrdItem[], f: ItemFilter): SrdItem[] {
  const q = f.q?.trim().toLowerCase();
  return list.filter(i =>
    (!q || `${i.name} ${i.line}`.toLowerCase().includes(q))
    && (!f.type || i.type === f.type)
    && (!f.kind || i.line === f.kind)
    && (!f.rarity || i.rarity === f.rarity));
}

export interface SpellFilter { q?: string; level?: number | null; school?: string; cls?: string }

export function filterSpells(list: SrdSpell[], f: SpellFilter): SrdSpell[] {
  const q = f.q?.trim().toLowerCase();
  return list.filter(s =>
    (!q || s.name.toLowerCase().includes(q))
    && (f.level == null || s.level === f.level)
    && (!f.school || s.school === f.school)
    && (!f.cls || s.classes.includes(f.cls)));
}

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** "3rd-level evocation", "Evocation cantrip", with "(ritual)" when it is one. */
export function spellLine(s: Pick<SrdSpell, 'level' | 'school' | 'ritual'>): string {
  const school = s.school.toLowerCase();
  const kind = s.level === 0 ? `${s.school} cantrip` : `${ORD[s.level] ?? `${s.level}th`}-level ${school}`;
  return `${kind}${s.ritual ? ' (ritual)' : ''}`;
}

/** A spell's name as a sheet might write it, to find it in the SRD: no case, notes in brackets or stars. */
const spellKey = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[*’']/g, '').replace(/\s+/g, ' ').trim();

/** Finds the SRD spell a sheet's spell is, by name ("Conjure Elemental (air elemental only)" is Conjure Elemental). */
export function findSrdSpell(list: SrdSpell[], name: string): SrdSpell | null {
  const key = spellKey(name);
  if (!key) return null;
  return list.find(s => spellKey(s.name) === key) ?? null;
}

/** A spell from the SRD as a row on a stat sheet: its level, cast from slots or at will until the DM says otherwise. */
export const srdToSheetSpell = (s: SrdSpell): SheetSpell => ({ id: newSpellId(), name: s.name, level: s.level, uses: null, used: 0 });

/**
 * An NPC's own copy of an SRD creature's stat sheet, named after the NPC (its
 * ticked spells and any changes are that NPC's), or after the creature while
 * the NPC has no name.
 */
export function srdToNpcSheet(
  m: SrdMonster, edition: SrdEdition, npcName: string, sheets: Pick<MonsterStatblock, 'name'>[] = [],
): Omit<MonsterStatblockInsert, 'campaign_id'> {
  return { ...srdToStatblock(m, edition), name: freeSheetName(npcName.trim() || m.name, sheets) };
}

/** A name no stat sheet has yet, so a creature's name still finds the one sheet: "Goblin", then "Goblin (2)"… */
export function freeSheetName(name: string, sheets: Pick<MonsterStatblock, 'name'>[]): string {
  const taken = new Set(sheets.map(s => s.name.trim().toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  let n = 2;
  while (taken.has(`${name} (${n})`.toLowerCase())) n++;
  return `${name} (${n})`;
}

/** A stat sheet of that name, if there is one: an SRD creature is run from it rather than a second copy. */
export const sheetNamed = <T extends Pick<MonsterStatblock, 'name'>>(sheets: T[], name: string): T | undefined =>
  sheets.find(s => s.name.trim().toLowerCase() === name.trim().toLowerCase());

/** What linking an SRD creature does, said under its preview. */
export const srdSheetNote = (sheets: Pick<MonsterStatblock, 'name'>[], name: string) =>
  (sheetNamed(sheets, name) ? `Uses your ${name} stat sheet.` : `Also adds ${name} to your stat sheets, to run it from.`);

const CREATURE_TYPES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];

/** The creature type a stat sheet files it under: "swarm of tiny beasts" is a beast. */
export function baseType(type: string): string {
  const t = type.toLowerCase();
  return CREATURE_TYPES.find(c => t.includes(c)) ?? 'other';
}

/** "Small humanoid (goblinoid), neutral evil". */
export const monsterLine = (m: SrdMonster) =>
  `${m.size} ${m.type}${m.subtype ? ` (${m.subtype})` : ''}${m.alignment ? `, ${m.alignment}` : ''}`;

/** The stat sheet a copied SRD monster becomes; its spell lists become spells to tick off. */
export function srdToStatblock(m: SrdMonster, edition: SrdEdition): Omit<MonsterStatblockInsert, 'campaign_id'> {
  const extra = m.vulnerabilities ? `Damage Vulnerabilities: ${m.vulnerabilities}\n\n` : '';
  const { content: text, spellcasting } = spellcastingFromText(m.text);
  return {
    world_id: null,
    name: m.name,
    creature_type: baseType(m.type),
    challenge_rating: m.cr,
    armor_class: m.ac,
    ac_descriptor: m.acNote ?? null,
    hit_points: m.hp,
    hit_dice: m.hitDice || null,
    speed: m.speed || null,
    str: m.str, dex: m.dex, con: m.con, int: m.int, wis: m.wis, cha: m.cha,
    saving_throws: m.saves ?? null,
    skills: m.skills ?? null,
    damage_immunities: m.immunities ?? null,
    damage_resistances: m.resistances ?? null,
    condition_immunities: m.conditionImmunities ?? null,
    senses: m.senses || null,
    languages: m.languages || null,
    content: `${monsterLine(m)}\n\n${extra}${text}`,
    spellcasting,
    dm_notes: null,
    tags: [SRD_SHORT[edition], m.size.toLowerCase(), m.subtype].filter(Boolean).join(', '),
    sort_order: 0,
  };
}

/** The item a copied SRD magic item or piece of equipment becomes. */
export function srdToItem(i: SrdItem): Omit<ItemInsert, 'campaign_id'> {
  return {
    name: i.name,
    item_type: i.type,
    rarity: i.rarity,
    attunement: i.attunement,
    attunement_note: i.attunementNote ?? null,
    value: i.cost ?? null,
    description: [i.line, i.text].filter(Boolean).join('\n\n') || null,
    dm_notes: null,
    image_path: null,
  };
}

/** The SRD item of that name, if there is one (a magic item before equipment of the same name). */
export const findSrdItem = (list: SrdItem[], name: string): SrdItem | null =>
  list.find(i => i.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

/** Random tables rate rarity on their own scale, without the underscore. */
const TABLE_RARITY: Record<string, string> = { common: 'common', uncommon: 'uncommon', rare: 'rare', very_rare: 'veryrare', legendary: 'veryrare', artifact: 'veryrare' };

/** An SRD magic item filling a magic-item table's row: its name, kind, attunement, rarity and text. */
export function srdToTableEntry(i: SrdItem): Pick<RandomEncounterEntry, 'name' | 'itemType' | 'attunement' | 'itemText'> & { rarity: string | null } {
  return {
    name: i.name,
    // "Weapon (any sword), rare (requires attunement)" is a weapon (any sword); the row has its own rarity.
    itemType: i.line.split(',')[0].trim() || undefined,
    attunement: i.attunement,
    itemText: i.text,
    rarity: i.rarity ? TABLE_RARITY[i.rarity] ?? null : null,
  };
}
