// A stat sheet's abilities, sorted into the sections of a 5e stat block:
// traits, actions, bonus actions, reactions, legendary and lair actions.
//
// They're kept in the one `content` column as text, each section under its
// own heading ("### Actions"), so exports, the assistant and older sheets all
// keep working. This file reads that text into sections (also the bare
// "Actions" lines SRD copies and imported sheets use) and writes it back, and
// splits a section into its entries ("Multiattack. The ogre makes…") for the
// sheet to show with their names set apart. Pure, so it's unit-tested.

export const SHEET_SECTIONS = [
  { key: 'traits', label: 'Traits', heading: 'Traits', aliases: ['traits', 'special traits', 'features'] },
  { key: 'actions', label: 'Actions', heading: 'Actions', aliases: ['actions'] },
  { key: 'bonus', label: 'Bonus actions', heading: 'Bonus Actions', aliases: ['bonus actions', 'bonus action'] },
  { key: 'reactions', label: 'Reactions', heading: 'Reactions', aliases: ['reactions', 'reaction'] },
  { key: 'legendary', label: 'Legendary actions', heading: 'Legendary Actions', aliases: ['legendary actions'] },
  { key: 'lair', label: 'Lair actions', heading: 'Lair Actions', aliases: ['lair actions'] },
] as const;

export type SheetSectionKey = typeof SHEET_SECTIONS[number]['key'];

/** The abilities text in sections. `overview` is whatever comes before the first heading. */
export type SheetSections = { overview: string } & Record<SheetSectionKey, string>;

export const emptySections = (): SheetSections => ({
  overview: '', traits: '', actions: '', bonus: '', reactions: '', legendary: '', lair: '',
});

const ALIAS = new Map<string, SheetSectionKey>(
  SHEET_SECTIONS.flatMap(s => s.aliases.map(a => [a, s.key] as [string, SheetSectionKey])),
);

/** The section a line heads ("### Actions", "Actions", "**Bonus Actions:**"), if it is a heading. */
export function headingOf(line: string): SheetSectionKey | null {
  const t = line.trim();
  if (!t || t.length > 40) return null;
  const bare = t
    .replace(/^#{1,6}\s*/, '')
    .replace(/^([*_]{1,3})(.+?)\1$/, '$2')
    .replace(/:$/, '')
    .trim()
    .toLowerCase();
  return ALIAS.get(bare) ?? null;
}

/** Reads a sheet's abilities text into its sections. */
export function parseSections(content: string | null | undefined): SheetSections {
  const lines: Record<keyof SheetSections, string[]> = {
    overview: [], traits: [], actions: [], bonus: [], reactions: [], legendary: [], lair: [],
  };
  let at: keyof SheetSections = 'overview';
  for (const line of (content ?? '').split('\n')) {
    const key = headingOf(line);
    if (key) { at = key; continue; }
    lines[at].push(line);
  }
  const out = emptySections();
  for (const key of Object.keys(lines) as (keyof SheetSections)[]) out[key] = lines[key].join('\n').trim();
  return out;
}

/** Writes sections back as the abilities text, each under its heading; empty ones are left out. */
export function serializeSections(s: SheetSections): string {
  const parts: string[] = [];
  if (s.overview.trim()) parts.push(s.overview.trim());
  for (const { key, heading } of SHEET_SECTIONS) {
    const text = s[key].trim();
    if (text) parts.push(`### ${heading}\n${text}`);
  }
  return parts.join('\n\n');
}

/** Each section as written, or the other's where it's empty (the assistant filling in what's missing). */
export function mergeSections(have: SheetSections, got: SheetSections): SheetSections {
  const out = { ...have };
  for (const key of Object.keys(have) as (keyof SheetSections)[]) if (!have[key].trim()) out[key] = got[key];
  return out;
}

/** True when the text has any section in it (not only an overview). */
export const hasSectionText = (s: SheetSections) => SHEET_SECTIONS.some(({ key }) => s[key].trim() !== '');

/** One line of a section: an entry with its name ("Multiattack"), a list item, or plain text. */
export interface SheetEntry { name: string | null; text: string; item?: boolean }

// A name is short and has no commas or colons outside its brackets:
// "Legendary Resistance (3/Day)", "Breath Weapon (Recharge 5–6)".
function looksLikeName(name: string): boolean {
  const base = name.replace(/\([^)]*\)/g, '').trim();
  return base.length > 0 && base.length <= 48 && /^[A-Z0-9]/.test(base)
    && !/[,:;!?]/.test(base) && base.split(/\s+/).length <= 6;
}

/** Splits one line into the entry's name and the rest. */
export function entryOf(line: string): SheetEntry {
  const t = line.trim();
  const item = /^[-•*]\s+/.test(t) && !/^\*\*/.test(t);
  if (item) return { name: null, text: t.replace(/^[-•*]\s+/, ''), item: true };
  // **Name.** rest · ***Name.*** rest · **Name**. rest
  const bold = /^([*_]{1,3})(.+?)\1(.*)$/.exec(t);
  if (bold) {
    const name = bold[2].trim().replace(/[.:]$/, '').trim();
    const rest = bold[3].replace(/^\s*[.:]/, '').trim();
    if (rest && looksLikeName(name)) return { name, text: rest };
  }
  // Name. rest
  const plain = /^([^.]+?)\.\s+(\S.*)$/.exec(t);
  if (plain && looksLikeName(plain[1])) return { name: plain[1].trim(), text: plain[2] };
  return { name: null, text: t };
}

/** A section's text as its entries, one per non-blank line. */
export const sectionEntries = (text: string): SheetEntry[] =>
  text.split('\n').filter(l => l.trim()).map(entryOf);
