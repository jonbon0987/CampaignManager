import { describe, it, expect } from 'vitest';
import { itemsToProposals, formatTranscript, normalizeConfidence, partsLabel, entityKey, mergeEntityChange, cleanTitle, type KnownIds, type EntityChange, type SessionFieldChange } from './chronicle';

const lines = [
  { start_ms: 1_000, speaker: 'DM', text: 'The rain hammers the docks as Brenna Coldwater steps out.' },
  { start_ms: 4_000, speaker: 'Kutter (Sam)', text: 'I ask Brenna whether Gorval came back.' },
  { start_ms: 9_500, speaker: 'DM', text: '"Gorval never returned," she says. "He was with Sable Thorne."' },
];

const known = (): KnownIds => ({
  pc: new Set(['pc-kutter']),
  npc: new Set(['npc-brenna', 'npc-gorval']),
  location: new Set(['loc-docks']),
  faction: new Set(['fac-hand']),
  lore: new Set(),
  hook: new Set(['hook-gorval']),
});

const run = (items: unknown[]) =>
  itemsToProposals(items, { sessionId: 's1', lines, known: known(), pcNames: new Map([['pc-kutter', 'Kutter']]) });

describe('formatTranscript', () => {
  it('numbers lines from 1 with a clock and speaker', () => {
    expect(formatTranscript(lines).split('\n')[1]).toBe('[2] 0:00:04 Kutter (Sam): I ask Brenna whether Gorval came back.');
  });
});

describe('itemsToProposals', () => {
  it('takes the quote, time and speaker from the cited transcript line', () => {
    const [p] = run([{ kind: 'npc', matched_id: 'npc-brenna', name: 'Brenna Coldwater', interaction: 'Told the party Gorval never returned.', source_line: 3, confidence: 0.9 }]);
    expect(p).toMatchObject({ group_key: 'npcs', source_ms: 9_500, source_speaker: 'DM', source_quote: lines[2].text });
  });

  it('leaves the source empty when the cited line doesn’t exist', () => {
    const [p] = run([{ kind: 'summary', text: 'They met Brenna.', source_line: 99 }]);
    expect(p).toMatchObject({ source_ms: null, source_quote: null, source_speaker: null });
  });

  it('updates an existing NPC: new details append, disposition is set, blanks are dropped', () => {
    const [p] = run([{ kind: 'npc', matched_id: 'npc-brenna', name: 'Brenna', description: 'Owes the harbormaster money.', disposition: 'Wary', status: null, role: 'ignored for existing', interaction: 'Spoke with Kutter.', source_line: 1 }]);
    const a = p.action as EntityChange;
    expect(a).toMatchObject({ kind: 'entity', entity_type: 'npc', matched_id: 'npc-brenna', entry: 'Spoke with Kutter.' });
    expect(a.set).toEqual({ disposition: 'Wary', met_by_pcs: true });
    expect(a.append).toEqual({ description: 'Owes the harbormaster money.' });
  });

  it('treats an id the campaign doesn’t have as a new entry', () => {
    const [p] = run([{ kind: 'npc', matched_id: 'made-up-id', name: 'Tamsin', role: 'Ferryman', description: 'Takes stories as fare.', interaction: 'Rowed the party across.', source_line: 2 }]);
    const a = p.action as EntityChange;
    expect(a.matched_id).toBeNull();
    expect(a.set).toMatchObject({ name: 'Tamsin', role: 'Ferryman', description: 'Takes stories as fare.', status: 'active', met_by_pcs: true });
    expect(a.append).toEqual({});
  });

  it('drops PC items for characters not in the campaign, and names the ones that are', () => {
    const out = run([
      { kind: 'pc', pc_id: 'pc-kutter', did: 'Pressed Brenna for answers.', source_line: 2 },
      { kind: 'pc', pc_id: 'pc-nobody', did: 'Something.', source_line: 2 },
    ]);
    expect(out).toHaveLength(1);
    expect((out[0].action as EntityChange).name).toBe('Kutter');
  });

  it('merges several items about the same existing entity into one card', () => {
    const out = run([
      { kind: 'npc', matched_id: 'npc-gorval', name: 'Gorval', interaction: 'Reported missing.', source_line: 2, confidence: 0.9 },
      { kind: 'npc', matched_id: 'npc-gorval', name: 'Gorval', interaction: 'Last seen with Sable Thorne.', status: 'unknown', source_line: 3, confidence: 0.6 },
    ]);
    expect(out).toHaveLength(1);
    const a = out[0].action as EntityChange;
    expect(a.entry).toBe('Reported missing. Last seen with Sable Thorne.');
    expect(a.set.status).toBe('unknown');
    expect(a.confidence).toBe(0.6);
  });

  it('maps thread state changes and keeps is_active in step', () => {
    const [p] = run([{ kind: 'thread', matched_id: 'hook-gorval', title: 'Where is Gorval?', new_state: 'resolved', development: 'Found him.', source_line: 3 }]);
    expect((p.action as EntityChange).set).toEqual({ state: 'resolved', is_active: false });
    const [n] = run([{ kind: 'thread', matched_id: null, title: 'The sealed letter', category: 'not-a-category', development: 'Sable handed it over.', source_line: 3 }]);
    expect((n.action as EntityChange).set).toEqual({ title: 'The sealed letter', description: 'Sable handed it over.', state: 'seed', is_active: true });
  });

  it('turns session items into session field changes, loot in its own group', () => {
    const out = run([
      { kind: 'loot', text: '- 40 gp to Kutter', source_line: 2 },
      { kind: 'summary', text: 'The party reached the docks.', source_line: 1 },
      { kind: 'left_open', text: '- Who sealed the letter?' },
      { kind: 'combats', text: '   ' },
    ]);
    expect(out.map(p => [p.group_key, (p.action as SessionFieldChange).field])).toEqual([
      ['session', 'summary'], ['session', 'hooks_notes'], ['loot', 'loot_rewards'],
    ]);
    expect(out.map(p => p.sort_order)).toEqual([0, 1, 2]);
    expect((out[0].action as SessionFieldChange).session_id).toBe('s1');
  });

  it('orders by group, then by when it happened', () => {
    const out = run([
      { kind: 'location', matched_id: 'loc-docks', name: 'The Docks', happened: 'Arrived.', source_line: 1 },
      { kind: 'npc', matched_id: null, name: 'Sable Thorne', interaction: 'Named as Gorval’s companion.', source_line: 3 },
      { kind: 'npc', matched_id: 'npc-brenna', name: 'Brenna', interaction: 'Met at the docks.', source_line: 1 },
      { kind: 'pc', pc_id: 'pc-kutter', did: 'Asked questions.', source_line: 2 },
    ]);
    expect(out.map(p => (p.action as EntityChange).name)).toEqual(['Kutter', 'Brenna', 'Sable Thorne', 'The Docks']);
  });

  it('ignores junk items and entity items with nothing to say', () => {
    expect(run([null, 'text', { kind: 'unknown' }, { kind: 'faction', matched_id: 'fac-hand', name: 'The Grey Hand', learned: '' }])).toEqual([]);
  });
});

describe('itemsToProposals — a title for an untitled session', () => {
  const title = (text: string, source_line = 3) => ({ kind: 'title', text, source_line, confidence: 0.8 });
  const fields = (out: ReturnType<typeof run>) => out.map(p => (p.action as SessionFieldChange).field);

  it('proposes one title, heading the session record', () => {
    const out = run([{ kind: 'summary', text: 'The party reached the docks.', source_line: 1 }, title('The Drowned Bell'), title('A second idea')]);
    expect(fields(out)).toEqual(['title', 'summary']);
    expect(out[0]).toMatchObject({ group_key: 'session', sort_order: 0, source_ms: 9_500, action: { session_id: 's1', value: 'The Drowned Bell' } });
  });

  it('never proposes one for a session that already has a title', () => {
    const out = itemsToProposals([title('The Drowned Bell')], { sessionId: 's1', lines, known: known(), pcNames: new Map(), sessionTitled: true });
    expect(out).toEqual([]);
  });

  it('drops a title with nothing left once it is cleaned up', () => {
    expect(run([title('  ""  ')])).toEqual([]);
  });
});

describe('cleanTitle', () => {
  it('keeps one plain line: no quotes, heading marks, full stop or "Session 4:"', () => {
    expect(cleanTitle('“The Drowned Bell.”')).toBe('The Drowned Bell');
    expect(cleanTitle('Session 4: Ashes at Greywater')).toBe('Ashes at Greywater');
    expect(cleanTitle('## **Ashes at Greywater**\nwith a second line')).toBe('Ashes at Greywater');
    expect(cleanTitle("The Wolves' Den")).toBe("The Wolves' Den");
  });

  it('cuts a long title at a word, within the column’s limit', () => {
    const long = cleanTitle(`The ${'very '.repeat(40)}long night`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith('very')).toBe(true);
  });
});

describe('normalizeConfidence', () => {
  it('accepts fractions and percentages, defaults junk to 0.7', () => {
    expect(normalizeConfidence(0.9)).toBe(0.9);
    expect(normalizeConfidence(85)).toBe(0.85);
    expect(normalizeConfidence('nope')).toBe(0.7);
    expect(normalizeConfidence(null)).toBe(0.7);
  });
});

describe('itemsToProposals — current values', () => {
  it('drops changes to the value an entity already has, and the card if nothing is left', () => {
    const current = new Map<string, Record<string, unknown>>([
      ['hook-gorval', { state: 'active', is_active: true }],
      ['npc-brenna', { status: 'active', disposition: 'Wary', met_by_pcs: true }],
    ]);
    const out = itemsToProposals([
      { kind: 'thread', matched_id: 'hook-gorval', title: 'Where is Gorval?', new_state: 'active', development: '', source_line: 1 },
      { kind: 'npc', matched_id: 'npc-brenna', name: 'Brenna', disposition: 'Friendly', interaction: 'Helped.', source_line: 1 },
    ], { sessionId: 's1', lines, known: known(), pcNames: new Map(), current });
    expect(out).toHaveLength(1);
    expect((out[0].action as EntityChange).set).toEqual({ disposition: 'Friendly' });
  });
});

describe('itemsToProposals — player characters filed as NPCs', () => {
  it('sends an NPC item with a PC’s id or full name to that PC’s card', () => {
    const out = run([
      { kind: 'pc', pc_id: 'pc-kutter', did: 'Asked about Gorval.', source_line: 2, confidence: 0.9 },
      { kind: 'npc', matched_id: 'pc-kutter', name: 'Kutter', interaction: 'Pressed Brenna.', source_line: 2, confidence: 0.8 },
      { kind: 'npc', matched_id: null, name: ' kutter ', interaction: 'Kept watch.', source_line: 1 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].group_key).toBe('pcs');
    const pc = out[0].action as EntityChange;
    expect(pc).toMatchObject({ entity_type: 'pc', matched_id: 'pc-kutter', name: 'Kutter', entry: 'Asked about Gorval. Pressed Brenna. Kept watch.' });
  });

  it('keeps a real NPC match even when the name is a PC’s', () => {
    const [p] = run([{ kind: 'npc', matched_id: 'npc-brenna', name: 'Kutter', interaction: 'Met.', source_line: 1 }]);
    expect((p.action as EntityChange).entity_type).toBe('npc');
  });
});

describe('chronicle parts', () => {
  it('names the parts that couldn’t be written', () => {
    expect(partsLabel(['places'])).toBe('Places, lore and threads');
    expect(partsLabel(['session', 'people'])).toBe('The recap and party, and NPCs and factions');
  });

  it('keys cards by entity, or by name for new ones, and merges a change into a card', () => {
    const a: EntityChange = { kind: 'entity', entity_type: 'npc', matched_id: null, name: 'Sable Thorne', set: { role: 'Spy' }, append: {}, entry: 'Named.', reasoning: '', confidence: 0.9 };
    const b: EntityChange = { ...a, name: 'sable thorne ', set: { disposition: 'Cold' }, append: { description: 'Scarred.' }, entry: 'Seen at the docks.', confidence: 0.6 };
    expect(entityKey(a)).toBe(entityKey(b));
    expect(entityKey({ ...a, matched_id: 'npc-x' })).toBe('npc:npc-x');
    expect(mergeEntityChange({ ...a }, b)).toMatchObject({ entry: 'Named. Seen at the docks.', set: { role: 'Spy', disposition: 'Cold' }, append: { description: 'Scarred.' }, confidence: 0.6 });
  });
});

describe('itemsToProposals — a thread’s clock and links', () => {
  const withThread = (thread: Record<string, unknown>) => (items: unknown[]) =>
    itemsToProposals(items, {
      sessionId: 's1', lines, known: known(), pcNames: new Map(),
      current: new Map([['hook-gorval', { state: 'cold', is_active: true, clock_size: 6, clock_filled: 4, npc_ids: ['npc-brenna'], location_ids: [], faction_ids: [], ...thread }]]),
    });
  const thread = (extra: object) => ({ kind: 'thread', matched_id: 'hook-gorval', title: 'Where is Gorval?', development: 'The trail went cold at the docks.', source_line: 3, ...extra });
  const setOf = (out: ReturnType<typeof run>) => (out[0].action as EntityChange).set;

  it('moves the clock on by what the session did', () => {
    expect(setOf(withThread({})([thread({ clock_advance: 1 })]))).toMatchObject({ clock_filled: 5 });
  });

  it('wakes a cold thread whose clock it fills, and stops at full', () => {
    // It was already counted as live (cold isn't resolved), so is_active needs no change.
    expect(setOf(withThread({})([thread({ clock_advance: 5 })]))).toEqual({ clock_filled: 6, state: 'active' });
    expect(setOf(withThread({ state: 'seed', is_active: false })([thread({ clock_advance: 2 })]))).toMatchObject({ state: 'active', is_active: true });
  });

  it('leaves a thread with no clock, or nothing moving it, alone', () => {
    expect(setOf(withThread({ clock_size: null })([thread({ clock_advance: 2 })]))).not.toHaveProperty('clock_filled');
    expect(setOf(withThread({})([thread({ clock_advance: 0 })]))).not.toHaveProperty('clock_filled');
    expect(setOf(withThread({})([thread({ clock_advance: -2 })]))).not.toHaveProperty('clock_filled');
  });

  it('only adds links, to real records, keeping the ones already there', () => {
    const set = setOf(withThread({})([thread({ npc_ids: ['npc-gorval', 'made-up', 'npc-brenna'], location_ids: ['loc-docks'], faction_ids: ['nope'] })]));
    expect(set.npc_ids).toEqual(['npc-brenna', 'npc-gorval']);
    expect(set.location_ids).toEqual(['loc-docks']);
    expect(set).not.toHaveProperty('faction_ids');
  });

  it('links a new thread to what it involves', () => {
    const [p] = run([{ kind: 'thread', matched_id: null, title: 'The Grey Hand stirs', development: 'A letter.', npc_ids: ['npc-gorval', 'ghost'], faction_ids: ['fac-hand'], source_line: 1 }]);
    const set = (p.action as EntityChange).set;
    expect(set).toMatchObject({ npc_ids: ['npc-gorval'], faction_ids: ['fac-hand'] });
    expect(set).not.toHaveProperty('location_ids');
  });

  it('adds up two moves of one thread', () => {
    const out = withThread({})([thread({ clock_advance: 1, npc_ids: ['npc-gorval'] }), thread({ clock_advance: 1, location_ids: ['loc-docks'] })]);
    expect(out).toHaveLength(1);
    expect(setOf(out)).toMatchObject({ clock_filled: 5, npc_ids: ['npc-brenna', 'npc-gorval'], location_ids: ['loc-docks'] });
  });
});

describe('mergeEntityChange — lists and clocks', () => {
  it('joins lists and keeps the further clock', () => {
    const base = (set: EntityChange['set']): EntityChange => ({ kind: 'entity', entity_type: 'hook', matched_id: 'h', name: 'H', set, append: {}, entry: null, reasoning: '', confidence: 1 });
    const merged = mergeEntityChange(base({ npc_ids: ['a'], clock_filled: 3 }), base({ npc_ids: ['a', 'b'], clock_filled: 2 }));
    expect(merged.set).toEqual({ npc_ids: ['a', 'b'], clock_filled: 3 });
  });
});
