// An SRD spell's text as one stat sheet casts it. After "a Dexterity saving
// throw" comes its save DC, after "a ranged spell attack" its to-hit, after
// "your spellcasting ability modifier" the modifier, "1d8 + your spellcasting
// ability modifier" becomes "1d8 + 3", and a cantrip's damage is given at the
// caster's level when the sheet says it ("a 9th-level spellcaster", as 2014
// stat blocks do). Anything the sheet doesn't have is left as written.
//
// The result is the spell's markdown with each worked-out value as a link to
// "#sbt-…", which the spell card draws as a chip: a value to read, or dice,
// a to-hit or a check to roll. "#sbt-p-…" is one set in brackets, which the
// card draws with them so a line never breaks between "(" and the chip.
// Pure, so it's unit-tested.

import type { MonsterStatblock } from './database.types';
import { abilityMod } from './combat';
import { ABILITY_NAMES, normalizeSpellcasting, ordinal, type SpellAbility } from './spellcasting';
import { proficiencyForCr } from './statblocks';

/** What a sheet brings to casting a spell. Each is null when the sheet doesn't say. */
export interface Caster {
  ability: SpellAbility | null;
  /** The spellcasting ability's modifier. */
  mod: number | null;
  dc: number | null;
  attack: number | null;
  prof: number | null;
  /** Its spellcaster level, for cantrips. */
  level: number | null;
}

/** The kinds of chip a worked-out value is drawn as. */
export type TailorKind = 'value' | 'attack' | 'dice' | 'check';
export const TAILOR_HREF = '#sbt-';

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
const chip = (text: string, kind: TailorKind, title: string) => `[${text}](${TAILOR_HREF}${kind} "${title}")`;
/** A chip in brackets after what it explains: " (DC 14)". */
const after = (text: string, kind: TailorKind, title: string) => ` [${text}](${TAILOR_HREF}p-${kind} "${title}")`;

type SheetForCasting = Pick<MonsterStatblock, 'spellcasting' | 'int' | 'wis' | 'cha' | 'challenge_rating' | 'content'>;

/**
 * What a sheet casts with: its spell save DC and to-hit as written, or worked
 * out from its spellcasting ability score and CR when it leaves them blank.
 * Null when there's nothing to tailor a spell by.
 */
export function casterFromSheet(sb: SheetForCasting): Caster | null {
  const sc = normalizeSpellcasting(sb.spellcasting);
  const ability = sc?.ability ?? null;
  const score = ability ? sb[ability] : null;
  const mod = score != null ? abilityMod(score) : null;
  const prof = proficiencyForCr(sb.challenge_rating);
  const dc = sc?.save_dc ?? (mod != null && prof != null ? 8 + prof + mod : null);
  const attack = sc?.attack ?? (mod != null && prof != null ? prof + mod : null);
  const lv = sb.content?.match(/\b(\d{1,2})(?:st|nd|rd|th)-level spellcaster\b/i);
  const level = lv ? Math.min(20, Math.max(1, Number(lv[1]))) : null;
  if (dc == null && attack == null && mod == null && level == null) return null;
  return { ability, mod, dc, attack, prof, level };
}

/** What of the caster's a spell's text calls on: a save, a spell attack, the modifier… */
export type CasterPart = 'dc' | 'attack' | 'mod' | 'prof' | 'level';

/**
 * "spell save DC 14 · +6 to hit · Intelligence +3 · 9th-level spellcaster",
 * or only the parts a spell uses: a save spell has a DC and no to-hit.
 */
export function casterLine(c: Caster, uses?: ReadonlySet<CasterPart>): string {
  const has = (p: CasterPart) => !uses || uses.has(p);
  return [
    has('dc') && c.dc != null ? `spell save DC ${c.dc}` : null,
    has('attack') && c.attack != null ? `${signed(c.attack)} to hit` : null,
    has('mod') && c.ability ? `${ABILITY_NAMES[c.ability]}${c.mod != null ? ` ${signed(c.mod)}` : ''}` : null,
    // Only for a spell that names it.
    uses?.has('prof') && c.prof != null ? `proficiency bonus ${signed(c.prof)}` : null,
    has('level') && c.level != null ? `${ordinal(c.level)}-level spellcaster` : null,
  ].filter(Boolean).join(' · ');
}

const AB = '(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)';
const DICE = String.raw`\d*d\d+(?:\s*[+-]\s*\d+)?`;
const PARTS = [
  String.raw`(?<dm>\d*d\d+)\s*(?:\+|plus)\s*your spellcasting ability modifier`,
  // A save against the caster: "a Dexterity saving throw", unless the sentence names the DC itself.
  String.raw`\b(?:an?|another) ${AB} saving throw\b(?![^.]*spell save DC)`,
  String.raw`(?<ssdc>your spell save DC)\b`,
  String.raw`(?<atk>\b(?:melee|ranged) spell attack)\b`,
  String.raw`(?<sam>your spell attack modifier)`,
  String.raw`(?<mod>your spellcasting ability modifier)`,
  String.raw`(?<abil>your spellcasting ability)\b`,
  String.raw`(?<pb>your proficiency bonus)`,
  String.raw`\((?<pdice>${DICE})\)`,
  String.raw`\b(?<dice>${DICE})\b`,
];

// "…increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10)."
// (2024: "…when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10).")
const TIERS = /(?:5th level|levels? 5) \(([^)]+)\), 11(?:th level)? \(([^)]+)\),? and 17(?:th level)? \(([^)]+)\)[^.]*\./i;
// Eldritch Blast: "two beams at 5th level, three beams at 11th level, and four beams at 17th level".
const BEAMS = /two beams at (?:5th level|level 5), three beams at (?:11th level|level 11), and four beams at (?:17th level|level 17)[^.]*\./i;
const MARK = '\u0000';

/** Where a cantrip's damage or beams stand at the caster's level, put after the sentence that scales it. */
function scaleNote(text: string, level: number | null): { text: string; note: string } {
  if (level == null) return { text, note: '' };
  const at = `its ${ordinal(level)} level`;
  const tier = (vals: string[]) => (level >= 17 ? vals[2] : level >= 11 ? vals[1] : level >= 5 ? vals[0] : null);
  const t = text.match(TIERS);
  if (t) {
    const v = tier([t[1], t[2], t[3]]);
    const note = v ? ` (${at}: ${chip(v, 'dice', 'Its cantrip damage')})` : ` (${at}: no increase yet)`;
    return { text: text.replace(TIERS, m => m + MARK), note };
  }
  const b = text.match(BEAMS);
  if (b) {
    const v = tier(['two beams', 'three beams', 'four beams']);
    return { text: text.replace(BEAMS, m => m + MARK), note: ` (${at}: ${v ? chip(v, 'value', 'Its beams') : 'one beam'})` };
  }
  return { text, note: '' };
}

/** The spell's text with the caster's numbers worked in (markdown; see TAILOR_HREF), and which of them it used. */
export function tailorSpell(text: string, c: Caster): { markdown: string; uses: Set<CasterPart> } {
  const uses = new Set<CasterPart>();
  const use = (p: CasterPart, out: string) => { uses.add(p); return out; };
  const scaled = scaleNote(text, c.level);
  if (scaled.note) uses.add('level');
  const re = new RegExp(PARTS.join('|'), 'gi');
  const out = scaled.text.replace(re, (whole, ...args) => {
    const g = args[args.length - 1] as Record<string, string | undefined>;
    if (g.dm) {
      if (c.mod == null) return `${chip(g.dm, 'dice', 'Roll it')}${whole.slice(g.dm.length)}`;
      const dice = c.mod === 0 ? g.dm : `${g.dm} ${c.mod > 0 ? '+' : '-'} ${Math.abs(c.mod)}`;
      return use('mod', `${whole}${after(dice, 'dice', 'With its modifier')}`);
    }
    if (g.ssdc) return c.dc != null ? use('dc', `${whole}${after(String(c.dc), 'value', 'Its spell save DC')}`) : whole;
    if (g.atk) return c.attack != null ? use('attack', `${whole}${after(`${signed(c.attack)} to hit`, 'attack', 'Its spell attack')}`) : whole;
    if (g.sam) return c.attack != null ? use('attack', `${whole}${after(signed(c.attack), 'attack', 'Its spell attack modifier')}`) : whole;
    if (g.mod) return c.mod != null ? use('mod', `${whole}${after(signed(c.mod), 'value', 'Its spellcasting ability modifier')}`) : whole;
    if (g.abil) {
      if (!c.ability) return whole;
      const name = ABILITY_NAMES[c.ability];
      return use('mod', c.mod != null ? `${whole}${after(`${name} ${signed(c.mod)}`, 'check', 'Its spellcasting ability')}` : `${whole} (${name})`);
    }
    if (g.pb) return c.prof != null ? use('prof', `${whole}${after(signed(c.prof), 'value', 'Its proficiency bonus')}`) : whole;
    if (g.pdice) return after(g.pdice, 'dice', 'Roll it').slice(1);
    if (g.dice) return chip(whole, 'dice', 'Roll it');
    // A saving throw against the caster.
    return c.dc != null ? use('dc', `${whole}${after(`DC ${c.dc}`, 'value', 'Its spell save DC')}`) : whole;
  });
  return { markdown: out.replace(MARK, scaled.note), uses };
}

/** The spell's text with the caster's numbers worked in. */
export const tailorSpellText = (text: string, c: Caster) => tailorSpell(text, c).markdown;
