// The parts a campaign book can hold, by name, in print order. Kept apart
// from the templates so the export dialog can list them without loading
// react-pdf.

export type SectionKey =
  | 'overview' | 'party' | 'cast' | 'factions' | 'places' | 'lore' | 'threads'
  | 'modules' | 'sessions' | 'encounters' | 'bestiary' | 'items';

export const SECTION_INFO: { key: SectionKey; title: string; hint: string }[] = [
  { key: 'overview', title: 'The campaign', hint: 'The pitch, the story so far, house rules' },
  { key: 'party', title: 'The party', hint: 'Characters and what they carry' },
  { key: 'cast', title: 'Cast', hint: 'Every NPC, with portraits' },
  { key: 'factions', title: 'Factions', hint: 'Agendas, key figures, members' },
  { key: 'places', title: 'Places', hint: 'Maps, read-aloud, who is there' },
  { key: 'lore', title: 'Lore', hint: 'By category' },
  { key: 'threads', title: 'Threads', hint: 'Story threads, clocks, the Inbox' },
  { key: 'modules', title: 'Modules', hint: 'Parts, scenes and handouts' },
  { key: 'sessions', title: 'Sessions', hint: 'Recaps, loot, prep' },
  { key: 'encounters', title: 'Encounters', hint: 'Encounters and random tables' },
  { key: 'bestiary', title: 'Stat sheets', hint: 'Every creature’s stat block' },
  { key: 'items', title: 'Items', hint: 'Treasury and magic items' },
];

export const ALL_SECTION_KEYS: SectionKey[] = SECTION_INFO.map(s => s.key);

export const sectionTitle = (key: SectionKey) => SECTION_INFO.find(s => s.key === key)!.title;
