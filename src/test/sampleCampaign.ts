// A small but complete campaign, as gathered for export: a party, a cast,
// places, lore, threads, a module with parts and scenes, encounters, stat
// blocks and items. For tests and for scripts/pdfPreview.tsx.

import type { CampaignExport, ExportTables } from '../lib/campaignMarkdown';

const row = <T>(over: Record<string, unknown>) => ({ user_id: 'u', created_at: '', updated_at: '', ...over }) as T;

const empty: ExportTables = {
  player_characters: [], npcs: [], factions: [], locations: [], lore_entries: [], hooks: [], ideas: [], modules: [],
  module_dependencies: [], module_sheets: [], submodules: [], scenes: [], sessions: [], encounters: [], monster_statblocks: [],
  random_encounter_tables: [], items: [], item_holdings: [], treasury_entries: [], handouts: [], character_relationships: [], entity_session_entries: [],
  session_recordings: [], transcript_segments: [], recording_moments: [],
};

export function sampleCampaign(): CampaignExport {
  return {
    exportedAt: '2026-12-03T18:00:00.000Z',
    campaign: row({
      id: 'c1', name: 'thornwall', title: 'The Thornwall Inheritance', status: 'active', world_id: 'w1', world_date: { year: 1492, day: 140 },
      description: 'A frontier town, a dead baron’s will, and a vault that should never have been opened.',
      plot_summary: 'Baron Aldric Thorne died without an heir. His will names the party as executors, and his **vault** beneath the keep has been breached from below.\n\n- The Grey Hand wants the vault’s ledger.\n- Something older wants out.',
      world_info: 'The Sword Coast, a season after the floods.', major_characters: null,
      house_rules: [{ id: 'r1', topic: 'Rest and healing', title: 'Gritty rests', text: 'A long rest takes a week in town.' }],
    }),
    world: { id: 'w1', name: 'Faerûn', era: 'Dalereckoning', calendar: 'DR', year: 1492, calendar_months: null },
    canon: {
      npcs: [row({ id: 'n9', name: 'Elminster', role: 'Sage of Shadowdale', status: 'active', description: 'Pipe smoke and riddles.', faction_ids: [], met_by_pcs: false })],
      locations: [row({ id: 'l9', name: 'Waterdeep', location_type: 'City', parent_id: null, description: 'The City of Splendors.' })],
      lore_entries: [row({ id: 'lo9', title: 'The Weave', category: 'Magic', content: 'All magic flows through it.', dm_only: false })],
    },
    tables: {
      ...empty,
      player_characters: [
        row({ id: 'p1', character_name: 'Kael Ashborn', race: 'Elf', class: 'Wizard', level: 5, armor_class: 13, max_hp: 27, player_name: 'Sam', is_active: true,
          background: 'Apprenticed to a hedge wizard who vanished.', story_hooks: 'Seeks the *Ashen Codex*.', key_npc_ids: ['n1'], faction_ids: [], passive_perception: 13 }),
        row({ id: 'p2', character_name: 'Brannoc', race: 'Dwarf', class: 'Fighter', level: 5, armor_class: 18, max_hp: 49, player_name: 'Alex', is_active: true,
          background: 'Former vault guard of the Thorne family.', key_npc_ids: [], faction_ids: [] }),
      ],
      npcs: [
        row({ id: 'n1', name: 'Sable Thorne', role: 'Spymaster', status: 'active', disposition: 'wary', description: 'The baron’s niece. Works for @[the Grey Hand](faction:f1).',
          hooks_motivations: 'Wants the ledger before anyone reads it.', faction_ids: ['f1'], location_id: 'l2', met_by_pcs: true, dm_notes: 'She burned the second will.', statblock_id: 'm2' }),
        row({ id: 'n2', name: 'Old Merrit', role: 'Gravedigger', status: 'active', description: 'Knows every tunnel under the keep → and will sell the map for ale.', faction_ids: [] }),
      ],
      factions: [row({ id: 'f1', name: 'The Grey Hand', faction_type: 'Thieves’ guild', overview: 'Smugglers who run the river trade.', agenda: 'Own the ledger, own the town.', key_figure_ids: ['n1'] })],
      locations: [
        row({ id: 'l1', name: 'Thornwall', location_type: 'Town', region: 'Sword Coast', population: '900', parent_id: null, read_aloud: 'Smoke rises over slate roofs; the keep squats on its hill like a sleeping toad.', description: 'A river town under the keep.' }),
        row({ id: 'l2', name: 'The Drowned Lantern', location_type: 'Tavern', parent_id: 'l1', description: 'Low beams, river damp, good stew.' }),
        row({ id: 'l3', name: 'The Thorne Vault', location_type: 'Dungeon', parent_id: 'l1', description: 'Three chambers cut into the hill. The lowest is flooded.', dm_notes: 'The ledger is in chamber 3.' }),
      ],
      lore_entries: [row({ id: 'lo1', title: 'The Ashen Codex', category: 'Artifacts', content: 'A book bound in grey leather that writes itself.', dm_only: true })],
      hooks: [
        row({ id: 'h1', title: 'The baron’s will', state: 'active', is_active: true, category: 'main_plot', description: 'Execute the will before the Grey Hand does.', clock_size: 6, clock_filled: 2, clock_label: 'The Grey Hand finds the ledger', npc_ids: ['n1'], location_ids: ['l3'], module_id: 'mod1', player_text: 'The will names you executors.' }),
        row({ id: 'h2', title: 'Voices in the river', state: 'seed', is_active: true, description: 'Fishermen hear singing under the water.' }),
      ],
      ideas: [row({ id: 'i1', text: 'A ghost in the vault', tag: 'npc' })],
      modules: [
        row({ id: 'mod1', chapter: '1', title: 'Into the Thorne Vault', status: 'active', synopsis: 'The party opens the vault, finds it already breached, and races the Grey Hand to the ledger.', rewards: '250 gp, the *Ashen Codex*', encounters: 'Rats early, the guardian late.', node_role: 'start' }),
      ],
      submodules: [
        row({ id: 'sub1', module_id: 'mod1', title: 'The Upper Vault', submodule_type: 'dungeon', summary: 'Dusty halls and a broken seal.', sort_order: 0, linked_encounter_ids: JSON.stringify(['e1']) }),
        row({ id: 'sub2', module_id: 'mod1', title: 'The Flooded Chamber', submodule_type: 'dungeon', summary: 'Black water and the vault guardian.', sort_order: 1 }),
      ],
      scenes: [
        row({ id: 'sc1', submodule_id: 'sub1', title: 'The Broken Seal', scene_type: 'exploration', sort_order: 0,
          read_aloud: 'The great door hangs open. Someone has cut the wax seal clean through, and the dust inside is churned with bootprints.',
          content: 'A DC 13 Survival check reads the prints: **four** people, one limping, all heading down.\n\n> [!note] If Brannoc is present, he recognises the guard rotation marks.',
          dm_notes: 'The limping one is @[Sable Thorne](npc:n1).' }),
        row({ id: 'sc2', submodule_id: 'sub1', title: 'Rats in the Archive', scene_type: 'combat', sort_order: 1, content: 'Shelves of rotten ledgers. The rats nest in the paper.', linked_monster_ids: JSON.stringify(['m1']) }),
        row({ id: 'sc3', submodule_id: 'sub2', title: 'The Guardian Wakes', scene_type: 'combat', sort_order: 0,
          read_aloud: 'The water stirs. Something stands up out of it — tall, wrapped in chains, and very old.',
          content: '| Round | What happens |\n| --- | --- |\n| 1 | The guardian rises |\n| 2 | The chains lash out |\n| 3+ | The water drains, revealing the ledger |' }),
      ],
      sessions: [
        row({ id: 's1', session_number: 1, title: 'The Reading of the Will', status: 'done', session_date: '2026-11-20', summary: 'The party met at the Drowned Lantern and heard the will read.', hooks_notes: 'Who cut the seal?', plan: {} }),
        row({ id: 's2', session_number: 2, title: null, status: 'planned', session_date: null, prep_notes: 'Open on the vault door.', plan: { scene_ids: ['sc1', 'sc2'], npc_ids: ['n1'] } }),
      ],
      monster_statblocks: [
        row({ id: 'm1', name: 'Swarm of Rats', creature_type: 'Medium swarm of Tiny beasts, unaligned', challenge_rating: '1/4', armor_class: 10, hit_points: 24, hit_dice: '7d8 – 7', speed: '30 ft.',
          str: 9, dex: 11, con: 9, int: 2, wis: 10, cha: 3, damage_resistances: 'bludgeoning, piercing, slashing', senses: 'darkvision 30 ft., passive Perception 10', languages: '—', sort_order: 0,
          content: '***Keen Smell.*** The swarm has advantage on Wisdom (Perception) checks that rely on smell.\n\n### Actions\n\n***Bites.*** *Melee Weapon Attack:* +2 to hit, reach 0 ft. *Hit:* 7 (2d6) piercing damage.' }),
        row({ id: 'm2', name: 'Spy', creature_type: 'Medium humanoid (any race), any alignment', challenge_rating: '1', armor_class: 12, hit_points: 27, hit_dice: '6d8', speed: '30 ft.',
          str: 10, dex: 15, con: 10, int: 12, wis: 14, cha: 16, skills: 'Deception +5, Insight +4, Stealth +4', sort_order: 1, content: '***Sneak Attack (1/Turn).*** Extra 7 (2d6) damage.' }),
      ],
      encounters: [row({ id: 'e1', name: 'Rat Tide', difficulty: 'easy', status: 'ready', sort_order: 0, environment: 'dungeon', party_size: 2, party_level: 5,
        description: 'The swarms pour from the shelves.',
        combatants: JSON.stringify([{ id: 'x', source: 'saved', statblock_id: 'm1', name: 'Swarm of Rats', creature_type: null, challenge_rating: '1/4', count: 3, notes: 'from the shelves' }]) })],
      random_encounter_tables: [row({ id: 'rt1', name: 'Vault noises', kind: 'event', die_size: 6, sort_order: 0, entries: JSON.stringify([
        { id: 'a', name: 'Dripping', description: 'Water somewhere below.', weight: 3, rarity: null },
        { id: 'b', name: 'Footsteps', description: 'The Grey Hand, two rooms ahead.', weight: 2, rarity: null },
        { id: 'c', name: 'Singing', description: 'From under the water.', weight: 1, rarity: null },
      ]) })],
      items: [row({ id: 'it1', name: 'Ashen Codex', item_type: 'wondrous', rarity: 'rare', attunement: true, attunement_note: 'by a wizard', value: null, description: 'Writes the last thing its reader dreamed.' })],
      item_holdings: [row({ id: 'ih1', item_id: 'it1', pc_id: 'p1', quantity: 1, attuned: false, session_id: 's1', note: null })],
      treasury_entries: [row({ id: 'te1', gp: 120, sp: 5, cp: 0, ep: 0, pp: 0, note: 'Advance from the will' })],
      character_relationships: [row({ id: 'cr1', from_kind: 'npc', from_id: 'n1', to_kind: 'pc', to_id: 'p2', relationship_type: 'rival', label: 'old grudge' })],
      entity_session_entries: [row({ id: 'es1', session_id: 's1', entity_type: 'npc', entity_id: 'n1', text: 'Contested the will.' })],
    },
  };
}
