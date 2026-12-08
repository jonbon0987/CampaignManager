// A stat sheet's spells and cantrips (monster_statblocks.spellcasting, a jsonb
// column; migrations/0056): how it casts (ability, save DC, spell attack), its
// spell slots by level, and each spell with how many times it can be cast. The
// uses and slots spent are kept on the sheet, ticked off at the table and
// restored by a long rest.
//
// A spell with `uses` set has its own uses ("2/day"). One without is at will,
// or cast from that level's slots when the sheet has slots at that level.
// Cantrips are level 0. A level of null is unknown (an SRD 2024 copy says
// "2/Day each: Fireball", not the spell's level).
//
// Pure, so it's unit-tested; normalizeSpellcasting guards every write.

export type SpellAbility = 'int' | 'wis' | 'cha';

export interface SheetSpell {
  id: string;
  name: string;
  /** 0 for a cantrip, 1–9, or null when not known. */
  level: number | null;
  /** Times it can be cast before a rest; null when at will or cast from slots. */
  uses: number | null;
  /** Uses spent. */
  used: number;
}

export interface SpellSlot { level: number; max: number; used: number }

export interface Spellcasting {
  ability: SpellAbility | null;
  save_dc: number | null;
  attack: number | null;
  slots: SpellSlot[];
  spells: SheetSpell[];
}

export const MAX_SPELLS = 150;
export const MAX_USES = 12;
export const MAX_SLOTS = 9;
const MAX_NAME = 120;

export const ABILITY_NAMES: Record<SpellAbility, string> = { int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

export const emptySpellcasting = (): Spellcasting => ({ ability: null, save_dc: null, attack: null, slots: [], spells: [] });

export const newSpellId = () => Math.random().toString(36).slice(2, 10);

/** "1st", "2nd", "3rd", "4th" … */
export const ordinal = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

/** "Cantrip", "3rd level", or '' when not known. */
export const levelLabel = (level: number | null) => (level == null ? '' : level === 0 ? 'Cantrip' : `${ordinal(level)} level`);

const int = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.trim().replace(/^\+/, '')) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
};

function abilityOf(v: unknown): SpellAbility | null {
  if (typeof v !== 'string') return null;
  const k = v.trim().toLowerCase().slice(0, 3);
  return k === 'int' || k === 'wis' || k === 'cha' ? k : null;
}

function slotsOf(v: unknown): SpellSlot[] {
  const pairs: [unknown, unknown][] = Array.isArray(v)
    ? v.map(s => (s && typeof s === 'object' ? [(s as SpellSlot).level, s] : [null, null]))
    : v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>) : [];
  const byLevel = new Map<number, SpellSlot>();
  for (const [lv, raw] of pairs) {
    const level = Number(lv);
    if (!Number.isInteger(level) || level < 1 || level > 9) continue;
    const obj = raw && typeof raw === 'object' ? raw as Partial<SpellSlot> : { max: raw as number };
    const max = int(obj.max, 0, MAX_SLOTS);
    if (!max) continue;
    byLevel.set(level, { level, max, used: int(obj.used, 0, max) ?? 0 });
  }
  return [...byLevel.values()].sort((a, b) => a.level - b.level);
}

function spellsOf(v: unknown): SheetSpell[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: SheetSpell[] = [];
  for (const raw of v) {
    if (out.length >= MAX_SPELLS) break;
    const s = (typeof raw === 'string' ? { name: raw } : raw) as Record<string, unknown> | null;
    if (!s || typeof s !== 'object') continue;
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, MAX_NAME) : '';
    if (!name) continue;
    const level = int(s.level, 0, 9);
    const uses = int(s.uses ?? s.per_day, 0, MAX_USES) || null;
    let id = typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 40) : newSpellId();
    while (seen.has(id)) id = newSpellId();
    seen.add(id);
    out.push({ id, name, level, uses, used: uses ? int(s.used, 0, uses) ?? 0 : 0 });
  }
  return out;
}

/** A spellcasting value cleaned up, or null when it holds nothing. */
export function normalizeSpellcasting(raw: unknown): Spellcasting | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const sc: Spellcasting = {
    ability: abilityOf(r.ability),
    save_dc: int(r.save_dc, 1, 40),
    attack: int(r.attack, -10, 30),
    slots: slotsOf(r.slots),
    spells: spellsOf(r.spells),
  };
  return isEmptySpellcasting(sc) ? null : sc;
}

export const isEmptySpellcasting = (sc: Spellcasting | null | undefined) =>
  !sc || (sc.spells.length === 0 && sc.slots.length === 0 && sc.ability == null && sc.save_dc == null && sc.attack == null);

/** The spells as the sheet shows them: cantrips, at-will spells, each level's slots, and spells with their own uses. */
export function spellGroups(sc: Spellcasting) {
  const slotLevels = new Set(sc.slots.map(s => s.level));
  const own = sc.spells.filter(s => s.uses != null);
  const free = sc.spells.filter(s => s.uses == null);
  return {
    cantrips: free.filter(s => s.level === 0),
    atWill: free.filter(s => s.level !== 0 && (s.level == null || !slotLevels.has(s.level))),
    slotted: sc.slots.map(slot => ({ slot, spells: free.filter(s => s.level === slot.level) })),
    limited: [...own].sort((a, b) => (a.level ?? 10) - (b.level ?? 10)),
  };
}

/** Sets how many of a spell's uses are spent. */
export const spendSpell = (sc: Spellcasting, id: string, used: number): Spellcasting => ({
  ...sc,
  spells: sc.spells.map(s => (s.id === id && s.uses ? { ...s, used: Math.max(0, Math.min(s.uses, used)) } : s)),
});

/** Sets how many of a level's slots are spent. */
export const spendSlot = (sc: Spellcasting, level: number, used: number): Spellcasting => ({
  ...sc,
  slots: sc.slots.map(s => (s.level === level ? { ...s, used: Math.max(0, Math.min(s.max, used)) } : s)),
});

/** Every use and slot back. */
export const restoreAll = (sc: Spellcasting): Spellcasting => ({
  ...sc,
  slots: sc.slots.map(s => ({ ...s, used: 0 })),
  spells: sc.spells.map(s => ({ ...s, used: 0 })),
});

export const anySpent = (sc: Spellcasting | null | undefined) =>
  !!sc && (sc.slots.some(s => s.used > 0) || sc.spells.some(s => s.used > 0));

/**
 * The spells as edited, with the uses spent taken from the sheet as it is now
 * (ticked off at the table while the editor was open), so a save from the
 * editor never undoes a tick.
 */
export function withSpentFrom(next: Spellcasting | null, current: Spellcasting | null | undefined): Spellcasting | null {
  if (!next || !current) return next;
  const spell = new Map(current.spells.map(s => [s.id, s.used]));
  const slot = new Map(current.slots.map(s => [s.level, s.used]));
  return {
    ...next,
    spells: next.spells.map(s => ({ ...s, used: s.uses ? Math.min(s.uses, spell.get(s.id) ?? s.used) : 0 })),
    slots: next.slots.map(s => ({ ...s, used: Math.min(s.max, slot.get(s.level) ?? s.used) })),
  };
}

/** "Intelligence · spell save DC 14 · +6 to hit with spell attacks" */
export function castingLine(sc: Spellcasting): string {
  return [
    sc.ability ? ABILITY_NAMES[sc.ability] : null,
    sc.save_dc != null ? `spell save DC ${sc.save_dc}` : null,
    sc.attack != null ? `${sc.attack >= 0 ? '+' : ''}${sc.attack} to hit with spell attacks` : null,
  ].filter(Boolean).join(' · ');
}

/** The spells as plain lines, for exports, the PDF and the assistant: "1st level (4 slots): Shield, Magic Missile". */
export function spellLines(sc: Spellcasting): string[] {
  const g = spellGroups(sc);
  const names = (list: SheetSpell[]) => list.map(s => s.name).join(', ');
  const lines: string[] = [];
  if (g.cantrips.length) lines.push(`Cantrips (at will): ${names(g.cantrips)}`);
  if (g.atWill.length) lines.push(`At will: ${names(g.atWill)}`);
  for (const { slot, spells } of g.slotted) {
    lines.push(`${ordinal(slot.level)} level (${slot.max} slot${slot.max === 1 ? '' : 's'})${spells.length ? `: ${names(spells)}` : ''}`);
  }
  for (const s of g.limited) lines.push(`${s.name}${s.level ? ` (${ordinal(s.level)} level)` : ''}: ${s.uses}/day`);
  return lines;
}

// --------------- Reading spells out of stat-block text ---------------

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with']);

/** "detect evil and good" → "Detect Evil and Good"; names already in capitals are kept. */
export function titleSpell(name: string): string {
  if (/[A-Z]/.test(name)) return name;
  let depth = 0;
  return name.split(/(\s+)/).map((w, i) => {
    const open = depth > 0 || w.startsWith('(');
    depth += (w.match(/\(/g) ?? []).length - (w.match(/\)/g) ?? []).length;
    if (open || !w.trim() || (i > 0 && SMALL.has(w))) return w;
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join('');
}

/** Splits "fire bolt, light, conjure elemental (air elemental only)" at the commas outside brackets. */
function splitSpellList(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim().replace(/\.$/, '')).filter(Boolean);
}

type ListLine = { level: number | null; uses: number | null; slots?: number; names: string[] };

function listLine(line: string): ListLine | null {
  const t = line.trim().replace(/^[-•]\s*/, '');
  let m = /^cantrips \(at will\):\s*(.+)$/i.exec(t);
  if (m) return { level: 0, uses: null, names: splitSpellList(m[1]) };
  m = /^(\d)(?:st|nd|rd|th)[- ]level \((\d+) slots?\):\s*(.+)$/i.exec(t);
  if (m) return { level: +m[1], uses: null, slots: +m[2], names: splitSpellList(m[3]) };
  m = /^at will:\s*(.+)$/i.exec(t);
  if (m) return { level: null, uses: null, names: splitSpellList(m[1]) };
  m = /^(\d+)\/day(?: each)?:\s*(.+)$/i.exec(t);
  if (m) return { level: null, uses: +m[1], names: splitSpellList(m[2]) };
  return null;
}

const ABILITY_WORD = /\b(Intelligence|Wisdom|Charisma)\b/;

/**
 * Takes the spell lists out of a stat block's Spellcasting entries (as the SRD
 * writes them: "1st level (4 slots): …", "2/Day each: …") into a
 * spellcasting value, leaving the rest of the entry in the text.
 */
export function spellcastingFromText(content: string): { content: string; spellcasting: Spellcasting | null } {
  const lines = content.split('\n');
  const keep: string[] = [];
  const sc = emptySpellcasting();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    keep.push(line);
    i++;
    const head = /^\s*(?:\*\*)?([^.]*spellcasting[^.]*)\./i.exec(line);
    if (!head) continue;
    // The lists that follow it, blank lines between allowed.
    const found: ListLine[] = [];
    let end = i;
    for (let j = i; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      const l = listLine(lines[j]);
      if (!l) break;
      found.push(l);
      end = j + 1;
    }
    if (found.length === 0) continue;
    // Drop the lists (and the blank lines among them); the entry now ends with a full stop.
    i = end;
    keep[keep.length - 1] = line.replace(/:\s*$/, '.');
    if (!sc.ability) sc.ability = abilityOf(ABILITY_WORD.exec(line)?.[1]);
    sc.save_dc ??= int(/spell save DC (\d+)/i.exec(line)?.[1], 1, 40);
    sc.attack ??= int(/([+-]\d+) to hit with spell attacks/i.exec(line)?.[1], -10, 30);
    for (const l of found) {
      if (l.slots) sc.slots.push({ level: l.level!, max: Math.min(MAX_SLOTS, l.slots), used: 0 });
      for (const name of l.names) {
        sc.spells.push({ id: newSpellId(), name: titleSpell(name), level: l.level, uses: l.uses ? Math.min(MAX_USES, l.uses) : null, used: 0 });
      }
    }
  }
  const spellcasting = normalizeSpellcasting(sc);
  return { content: spellcasting ? keep.join('\n') : content, spellcasting };
}
