// src/lib/database.types.ts
// -----------------------------------------------------------
// Hand-authored types matching schema.sql.
// You can replace this with auto-generated types from the
// Supabase CLI once your project is set up:
//   npx supabase gen types typescript --project-id <id> > src/lib/database.types.ts
//
// Table row shapes are `type` aliases, not interfaces: supabase-js needs every
// Row/Insert/Update to fit Record<string, unknown>, which an interface doesn't
// (no implicit index signature). One table that fails turns them all to `never`.
// -----------------------------------------------------------

import type { Fight } from './combat';
import type { Spellcasting } from './spellcasting';

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

// --------------- World ---------------

export type DbWorld = {
  id: string;
  user_id: string;
  name: string;
  tagline: string;
  era: string;
  calendar: string;                  // the year's suffix, "DR"
  year: number;
  calendar_months: Json | null;      // [{ name, days }], read with lib/calendar monthsOf()
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type DbWorldInsert = Omit<DbWorld, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'calendar_months'> & { calendar_months?: Json | null };

// --------------- Campaign ---------------

export type Campaign = {
  id: string;
  user_id: string;
  world_id: string | null;       // FK to worlds — null for campaigns not yet linked
  name: string;                  // Short display name for the campaign list
  description: string | null;
  // Overview fields (moved from localStorage)
  title: string | null;
  plot_summary: string | null;
  major_characters: string | null;
  world_info: string | null;
  // World-level display fields
  party: string;
  status: 'active' | 'paused' | 'completed';
  last_played: string;
  sort_order: number;
  world_date: Json | null;           // where the campaign is in the world's time, { year, day }
  levelling: Levelling | null;       // how the party levels; null until the first wrap-up asks
  rules_edition: RulesEdition | null; // which rules rate encounters; null reads as 2014
  archived_at: string | null;        // when it was archived; null while in use
  session_repeat: SessionRepeat | null; // how often the table meets; null for no pattern
  house_rules?: Json | null;         // what this table plays differently; see lib/houseRules
  created_at: string;
  updated_at: string;
};

/** How often a campaign's table meets. */
export type SessionRepeat = 'weekly' | 'fortnightly';

/** How a campaign's party levels up: by experience points, or at story milestones. */
export type Levelling = 'xp' | 'milestone';

/** Which edition's rules a campaign plays by. */
export type RulesEdition = '2014' | '2024';

/**
 * Makes every nullable column optional. A nullable column left out of an insert
 * is stored as null, and left out of an upsert keeps what's stored, so a save
 * that sets only a few fields (quick-create, an import, one overview edit) is
 * valid without spelling out the rest.
 */
export type NullableOptional<T> =
  { [K in keyof T as null extends T[K] ? never : K]: T[K] }
  & { [K in keyof T as null extends T[K] ? K : never]?: T[K] };

// party, status and last_played are NOT NULL with database defaults (migration
// 0015), so a save that leaves them out keeps what's stored.
type CampaignDefaulted = 'party' | 'status' | 'last_played';
export type CampaignInsert = NullableOptional<Omit<Campaign, 'id' | 'user_id' | 'created_at' | 'updated_at' | CampaignDefaulted>>
  & Partial<Pick<Campaign, CampaignDefaulted>>;

// Campaigns fetched with an embedded session count (via PostgREST select)
export type CampaignWithCount = Campaign & { session_count: number };

// Join tables for linking global NPCs/Locations to campaigns
export type CampaignNPC = {
  met_by_pcs?: boolean | null;       // this campaign's party has met them
  disposition?: string | null;       // their attitude toward this campaign's party
  campaign_id: string;
  npc_id: string;
  user_id: string;
  added_at: string;
};

export type CampaignLocation = {
  campaign_id: string;
  location_id: string;
  user_id: string;
  added_at: string;
};

export type CampaignLoreLink = {
  campaign_id: string;
  lore_id: string;
  user_id: string;
  added_at: string;
};

// --------------- Row shapes (what comes back from SELECT) ---------------

export type PlayerRecapStatus = 'draft' | 'published';

export type Session = {
  id: string;
  user_id: string;
  campaign_id: string;
  session_number: number;
  session_date: string | null;       // ISO date string
  session_time: string | null;       // when it starts, 'HH:MM'
  summary: string | null;
  combats: string | null;
  loot_rewards: string | null;
  hooks_notes: string | null;
  dm_notes: string | null;           // DM-only — never expose to players
  title: string | null;
  status: SessionStatus;
  prep_notes: string | null;         // DM-only
  plan: SessionPlan;
  play: SessionPlay;
  world_start: Json | null;          // in-world date it began, { year, day }
  world_end: Json | null;
  timeline_event_id: string | null;  // the world Timeline event it was posted as
  /** The player recap (lib/recording/playerRecap): Markdown, scene by scene. Null until written. */
  player_recap?: string | null;
  /** 'draft': only the DM sees it. 'published': on the player page. */
  player_recap_status?: PlayerRecapStatus | null;
  created_at: string;
  updated_at: string;
};

/** A dice roll made during a session, newest first in its log. */
export interface PlayRoll { at: string; expr: string; total: number; rolls: number[]; /** What was rolled for: "Goblin · +4 to hit". */ label?: string }

/** A note jotted at the table, timestamped. */
export interface PlayNote { id: string; at: string; text: string }

/** A fight that ended during a session: its summary (lib/combat fightSummary) and XP (lib/levelling fightXp). */
export interface PlayFight { summary: string; xp: number }

/** What happened at the table, saved as the session is played. Every key is optional. */
export interface SessionPlay {
  started_at?: string;
  ended_at?: string;
  /** The agenda scene being played. */
  scene_id?: string | null;
  fight?: Fight | null;
  rolls?: PlayRoll[];
  notes?: PlayNote[];
  /** Player characters holding inspiration (their ids). */
  inspiration?: string[];
  /** Where the party stopped, written in the wrap-up; Prep and "Previously on" show it next time. */
  stopped?: string | null;
  /** Fights cleared from Initiative during the session: how each went, and what its foes were worth. */
  fights?: PlayFight[];
  /** When the end-of-session wrap-up was saved or skipped, so it isn't offered again. */
  wrapped_at?: string;
}

/** A session moves planned → live → done. */
export type SessionStatus = 'planned' | 'live' | 'done';

/** What the prep picked for a session, stored as links. Every key is optional. */
export interface SessionPlan {
  hook_ids?: string[];
  encounter_ids?: string[];
  npc_ids?: string[];
  scene_ids?: string[];
  checklist?: Record<string, boolean>;
}

export type PlayerCharacter = {
  id: string;
  user_id: string;
  campaign_id: string;
  character_name: string;
  player_name: string | null;
  race: string | null;
  class: string | null;
  level: number | null;
  max_hp: number | null;             // feeds the initiative tracker
  armor_class: number | null;
  background: string | null;
  story_hooks: string | null;
  key_npcs: string | null;          // text from before key NPCs were links (shown beside them)
  key_npc_ids: string[];
  portrait_path: string | null;      // an image in the entity-images bucket
  dm_notes: string | null;           // DM-only secrets
  is_active: boolean;
  faction_ids: string[];
  statblock_id: string | null;
  // Read off the player's own sheet, for the party strip in Play.
  sheet_url: string | null;          // D&D Beyond or wherever the sheet lives
  passive_perception: number | null;
  passive_insight: number | null;
  passive_investigation: number | null;
  spell_save_dc: number | null;
  xp: number | null;                 // for tables that level by XP
  created_at: string;
  updated_at: string;
};

export type NPC = {
  id: string;
  user_id: string;
  campaign_id: string | null;        // Optional FK to campaign — independent of world_id
  world_id: string | null;           // Optional FK to world — both can be set simultaneously
  name: string;
  role: string | null;
  affiliation: string | null;
  status: 'active' | 'deceased' | 'unknown';
  description: string | null;
  hooks_motivations: string | null;
  personality: string | null;       // the sheet's tabs (migrations/0057)
  ideals: string | null;
  flaws: string | null;
  roleplay_notes: string | null;
  dm_notes: string | null;
  location: string | null;          // text from before the place was a link (shown beside it)
  location_id: string | null;
  portrait_path: string | null;      // an image in the entity-images bucket
  disposition: string | null;        // attitude toward the party, e.g. "Wary", "Fearful ally"
  first_session: number | null;
  met_by_pcs: boolean;
  faction_ids: string[];
  statblock_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Location = {
  id: string;
  user_id: string;
  campaign_id: string | null;        // Optional FK to campaign — independent of world_id
  world_id: string | null;           // Optional FK to world — both can be set simultaneously
  name: string;
  region: string | null;
  location_type: string | null;      // continent | city | town | dungeon | faction_hq | landmark
  parent_id: string | null;          // self-FK — nests places into a tree (region › city › site)
  population: string | null;         // the number, e.g. "~12,000"
  population_notes: string | null;   // the sheet's tabs (migrations/0057)
  economy_theme: string | null;      // the economy in a few words, e.g. "Mining town"
  economy: string | null;
  religion: string | null;
  defenses: string | null;
  key_locations: string | null;      // spots without an entry of their own; the rest link by parent_id
  status: string | null;             // active | destroyed | unknown | compromised
  history: string | null;
  description: string | null;
  dm_notes: string | null;
  read_aloud: string | null;         // boxed text the DM reads as the party arrives
  map_path: string | null;           // a map, in the entity-images bucket
  map_pins: Json | null;             // pins on that map (lib/mapPins)
  created_at: string;
  updated_at: string;
};

export type Faction = {
  id: string;
  user_id: string;
  campaign_id: string | null;        // Optional FK to campaign — independent of world_id
  world_id: string | null;           // Optional FK to world — both can be set simultaneously
  name: string;
  faction_type: string | null;
  overview: string | null;
  key_figures: string | null;       // text from before key figures were links (shown beside them)
  key_figure_ids: string[];
  agenda: string | null;
  dm_notes: string | null;           // hidden agendas / secrets
  created_at: string;
  updated_at: string;
};

export type Hook = {
  id: string;
  user_id: string;
  campaign_id: string;
  title: string;
  category: string | null;           // kind: main_plot | side_quest | character_arc | faction
  description: string | null;
  state: string | null;              // thread lifecycle: seed | active | cold | resolved
  last_updated_session: number | null;
  is_active: boolean;
  dm_only_notes: string | null;
  clock_size: number | null;         // 4, 6 or 8 segments; null for no clock
  clock_filled: number;
  clock_label: string | null;        // what happens when it fills
  npc_ids: string[] | null;          // what the thread touches
  location_ids: string[] | null;
  faction_ids: string[] | null;
  module_id: string | null;
  player_text: string | null;        // the thread in the players' words, for the player page
  created_at: string;
  updated_at: string;
};

export type Idea = {
  id: string;
  user_id: string;
  campaign_id: string;
  text: string;
  tag: string | null;
  promoted_hook_id: string | null;   // set when promoted into a Thread (hook)
  created_at: string;
  updated_at: string;
};

export type IdeaInsert = Omit<Idea, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

export type LoreEntry = {
  id: string;
  user_id: string;
  world_id: string | null;           // Optional FK to world — independent of campaign_id
  campaign_id: string | null;        // Optional FK to campaign — both can be set simultaneously
  title: string;
  category: string | null;           // history | artifact | creature | magic | religion
  content: string | null;
  dm_only: boolean;
  created_at: string;
  updated_at: string;
};

export type TimelineEvent = {
  id: string;
  user_id: string;
  world_id: string | null;
  title: string;
  description: string | null;
  year: number;
  display_date: string;
  event_type: string;
  era: string;
  sort_order: number;
  /** Day of the year in the world's calendar; null for an event known only by its year. */
  day: number | null;
  created_at: string;
  updated_at: string;
};

export type TimelineEventInsert = Omit<TimelineEvent, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'day'> & { day?: number | null };

export type Module = {
  id: string;
  user_id: string;
  campaign_id: string;
  chapter: string | null;
  title: string;
  synopsis: string | null;
  status: 'planned' | 'active' | 'completed';
  played_session: number | null;
  encounters: string | null;
  rewards: string | null;
  dm_notes: string | null;
  faction_id: string | null;            // FK to factions — colors nodes in the story web
  node_role: 'start' | 'boss' | null;   // start = opening mission, boss = final encounter
  created_at: string;
  updated_at: string;
};

export type RelationshipType = 'ally' | 'rival' | 'foe' | 'neutral';
export type CharacterKind = 'pc' | 'npc' | 'faction';

export type CharacterRelationship = {
  id: string;
  user_id: string;
  campaign_id: string;
  from_id: string;                     // UUID of the source character
  from_kind: CharacterKind;            // 'pc' | 'npc'
  to_id: string;                       // UUID of the target character
  to_kind: CharacterKind;              // 'pc' | 'npc'
  relationship_type: RelationshipType; // 'ally' | 'rival' | 'foe' | 'neutral'
  label: string | null;                // optional short description on the edge
  created_at: string;
  updated_at: string;
};

export type CharacterRelationshipInsert = Omit<CharacterRelationship, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

// --------------- Module / Submodule Dependencies ---------------

export type DependencyType = 'required' | 'optional';

export type ModuleDependency = {
  id: string;
  user_id: string;
  campaign_id: string;
  dependent_id: string;     // the module that requires something done first
  prerequisite_id: string;  // the module that must be completed first
  dependency_type: DependencyType;
  group_id: string | null;  // shared UUID for OR groups; null for required rows
  label: string | null;
  threshold: number | null; // for OR groups: require at least N prereqs completed (null/1 = any 1)
  created_at: string;
  updated_at: string;
};

export type ModuleDependencyInsert = Omit<ModuleDependency, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

export type SubmoduleDependency = {
  id: string;
  user_id: string;
  dependent_id: string;
  prerequisite_id: string;
  dependency_type: DependencyType;
  group_id: string | null;
  label: string | null;
  created_at: string;
  updated_at: string;
};

export type SubmoduleDependencyInsert = Omit<SubmoduleDependency, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

// --------------- Insert shapes (omit server-set fields) ---------------

// The lifecycle fields have database defaults, so a save that leaves them out
// (the assistant, post-session capture) keeps what's stored.
type SessionLifecycle = 'title' | 'status' | 'prep_notes' | 'plan' | 'play' | 'world_start' | 'world_end' | 'timeline_event_id' | 'session_time';
export type SessionInsert = Omit<Session, 'id' | 'user_id' | 'created_at' | 'updated_at' | SessionLifecycle>
  & Partial<Pick<Session, SessionLifecycle>>;
// Link columns have database defaults, so a save that leaves them out keeps what's stored.
export type PlayerCharacterInsert = NullableOptional<Omit<PlayerCharacter, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'key_npc_ids' | PCTableFields>> & { key_npc_ids?: string[] } & Partial<Pick<PlayerCharacter, PCTableFields>>;
// The numbers off the player's sheet are optional on a save, so one that leaves them out keeps them.
export type PCTableFields = 'sheet_url' | 'passive_perception' | 'passive_insight' | 'passive_investigation' | 'spell_save_dc' | 'xp';
// disposition is optional: it's written by the session-recording review, and an
// NPC save that omits it (every edit form) leaves the stored value untouched.
// Every other nullable column is optional too (see NullableOptional): quick-create
// and world import save an NPC from a handful of fields.
export type NPCInsert = NullableOptional<Omit<NPC, 'id' | 'user_id' | 'created_at' | 'updated_at'>>;
type LocationExtras = 'read_aloud' | 'map_path' | 'map_pins' | 'population_notes' | 'economy_theme' | 'economy' | 'religion' | 'defenses' | 'key_locations';
export type LocationInsert = Omit<Location, 'id' | 'user_id' | 'created_at' | 'updated_at' | LocationExtras> & Partial<Pick<Location, LocationExtras>>;
export type FactionInsert = NullableOptional<Omit<Faction, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'key_figure_ids'>> & { key_figure_ids?: string[] };
type HookExtras = 'clock_size' | 'clock_filled' | 'clock_label' | 'npc_ids' | 'location_ids' | 'faction_ids' | 'module_id' | 'player_text';
export type HookInsert = Omit<Hook, 'id' | 'user_id' | 'created_at' | 'updated_at' | HookExtras> & Partial<Pick<Hook, HookExtras>>;
export type LoreEntryInsert = Omit<LoreEntry, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type ModuleInsert = Omit<Module, 'id' | 'user_id' | 'created_at' | 'updated_at'>;


export type MonsterStatblock = {
  id: string;
  user_id: string;
  campaign_id: string | null;        // NULL = world bestiary, non-null = campaign-specific
  world_id: string | null;           // NULL = unscoped; set for world-level bestiary entries
  name: string;
  creature_type: string | null;
  challenge_rating: string | null;
  armor_class: number | null;
  ac_descriptor: string | null;
  hit_points: number | null;
  hit_dice: string | null;
  speed: string | null;
  str: number | null;
  dex: number | null;
  con: number | null;
  int: number | null;
  wis: number | null;
  cha: number | null;
  saving_throws: string | null;
  skills: string | null;
  damage_immunities: string | null;
  damage_resistances: string | null;
  condition_immunities: string | null;
  senses: string | null;
  languages: string | null;
  content: string | null;            // traits, actions, bonus actions… each under a "### Actions" heading (lib/statSections)
  spellcasting: Spellcasting | null; // spells & cantrips with their uses (lib/spellcasting, migrations/0056)
  dm_notes: string | null;
  tags: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type Submodule = {
  id: string;
  user_id: string;
  module_id: string;
  title: string;
  submodule_type: string | null;
  summary: string | null;
  content: string | null;
  dm_notes: string | null;
  sort_order: number;
  linked_monster_ids: string | null;    // JSON array of MonsterStatblock UUIDs
  linked_encounter_ids: string | null;  // JSON array of Encounter UUIDs
  created_at: string;
  updated_at: string;
};
export type Scene = {
  id: string;
  user_id: string;
  submodule_id: string;
  title: string;
  scene_type: string | null;
  summary: string | null;
  content: string | null;
  dm_notes: string | null;
  read_aloud: string | null;          // boxed text the DM reads to the players, shown large in Play
  sort_order: number;
  linked_monster_ids: string | null;  // JSON array of MonsterStatblock UUIDs
  created_at: string;
  updated_at: string;
};
/** A picture to show the players, kept on a scene or on a session (migrations/0055). */
export type Handout = {
  id: string;
  user_id: string;
  campaign_id: string;
  scene_id: string | null;
  session_id: string | null;
  title: string;
  image_path: string;                 // an image in the entity-images bucket
  sort_order: number;
  created_at: string;
  updated_at: string;
};
export type HandoutInsert = Omit<Handout, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'session_id'> & { session_id?: string | null };

// --------------- Items and loot (migrations/0043_items.sql) ---------------

/** An item in a campaign's compendium: magic, treasure or gear. */
export type Item = {
  id: string;
  user_id: string;
  campaign_id: string;
  name: string;
  item_type: string | null;          // weapon | armor | potion | scroll | ring | rod | staff | wand | wondrous | gear | treasure | other
  rarity: string | null;             // common … artifact; null for something that isn't magic
  attunement: boolean;
  attunement_note: string | null;    // "by a wizard"
  value: string | null;              // "50 gp"
  description: string | null;        // what the players learn
  dm_notes: string | null;
  image_path: string | null;         // in the entity-images bucket
  created_at: string;
  updated_at: string;
};
export type ItemInsert = Omit<Item, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

/** Who has an item: a PC, or the party's stash (pc_id null), and since which session. */
export type ItemHolding = {
  id: string;
  user_id: string;
  campaign_id: string;
  item_id: string;
  pc_id: string | null;
  quantity: number;
  attuned: boolean;
  session_id: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};
export type ItemHoldingInsert = Omit<ItemHolding, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

/** A line in the party's ledger: coin in (positive) or out (negative). The balance is their sum. */
export type TreasuryEntry = {
  id: string;
  user_id: string;
  campaign_id: string;
  session_id: string | null;
  pc_id: string | null;              // who it went to or came from, if anyone
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
  note: string | null;
  created_at: string;
  updated_at: string;
};
export type TreasuryEntryInsert = Omit<TreasuryEntry, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

// --------------- Recently deleted (migrations/0042_recently_deleted.sql) ---------------

/** A deleted record, kept for 30 days. `batch` groups it with what its delete took along. */
export type TrashRow = {
  id: number;
  user_id: string;
  batch: number;
  table_name: string;
  record_id: string | null;
  data: { [key: string]: Json };
  relinks: Json;
  deleted_at: string;
};

/** One delete, as the "Recently deleted" list shows it: the record deleted, and how many others went with it. */
export type DeletedItem = Pick<TrashRow, 'batch' | 'table_name' | 'record_id' | 'data' | 'deleted_at'> & { extra: number };

// --------------- Player pages (migrations/0040_player_pages.sql) ---------------

/** What a campaign can show its players, one switch per item. */
export type ShareKind = 'npc' | 'location' | 'lore' | 'handout' | 'session' | 'thread';

/** The parts of a player page beyond its shared records, each off until switched on. */
export type PlayerPagePart = 'show_next_session' | 'show_world_date' | 'show_treasury' | 'show_house_rules';

/** A campaign's player page: the link players open, which can be turned off or replaced. */
export type PlayerPageLink = {
  campaign_id: string;
  user_id: string;
  token: string;
  enabled: boolean;
  show_next_session: boolean;
  show_world_date: boolean;
  show_treasury: boolean;
  show_house_rules: boolean;
  created_at: string;
  updated_at: string;
};

export type PlayerShare = {
  campaign_id: string;
  user_id: string;
  kind: ShareKind;
  item_id: string;
  created_at: string;
};

/** What player_page(token) returns: the shared items' player-facing fields only. */
export interface PlayerPageData {
  campaign: { name: string; title: string | null };
  party: { id: string; name: string; player: string | null; race: string | null; class: string | null; level: number | null; portrait: string | null }[];
  /** summary and loot when the recap is shared; story when the player recap is published. */
  recaps: { id: string; number: number; title: string | null; date: string | null; summary: string | null; loot: string | null; story?: string | null }[];
  handouts: { id: string; title: string; image: string }[];
  people: { id: string; name: string; role: string | null; status: NPC['status']; description: string | null; portrait: string | null }[];
  places: { id: string; name: string; type: string | null; region: string | null; description: string | null; map: string | null }[];
  lore: { id: string; title: string; category: string | null; content: string | null }[];
  /** Threads known to the party, in their own words. */
  threads: { id: string; title: string; text: string | null; done: boolean }[];
  /** Null unless the DM shows the next session. */
  schedule: { number: number | null; date: string | null; time: string | null; repeat: SessionRepeat | null; last_date: string | null; last_time: string | null } | null;
  /** Null unless the DM shows the in-world date. */
  world_date: { date: Json; months: Json | null; suffix: string | null } | null;
  /** Null unless the DM adds the house rules. */
  house_rules?: Json | null;
  /** Null unless the DM shows the treasure. */
  treasury: { cp: number; sp: number; ep: number; gp: number; pp: number } | null;
}

export type ModuleSheet = {
  id: string;
  user_id: string;
  module_id: string;
  title: string;
  sheet_type: string | null;
  content: string | null;
  dm_notes: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};
export type MonsterStatblockInsert = Omit<MonsterStatblock, "id" | "user_id" | "created_at" | "updated_at" | "spellcasting"> & { spellcasting?: Spellcasting | null };

// --------------- Encounter Builder ---------------

export interface EncounterCombatant {
  id: string;              // unique within the encounter
  source: 'saved' | 'custom';
  statblock_id: string | null;  // FK to monster_statblocks if source === 'saved'
  name: string;
  creature_type: string | null;
  challenge_rating: string | null;
  count: number;           // number of this creature in the encounter
  notes: string | null;
}

export type Encounter = {
  id: string;
  user_id: string;
  campaign_id: string | null;   // Optional FK — null for world-level encounter templates
  world_id: string | null;      // Optional FK — set for world-level encounter templates
  name: string;
  description: string | null;
  environment: string | null;   // dungeon | forest | urban | cave | open | etc.
  difficulty: string | null;    // easy | medium | hard | deadly
  party_size: number | null;
  party_level: number | null;
  combatants: string | null;    // JSON: EncounterCombatant[]
  dm_notes: string | null;
  status: 'draft' | 'ready' | 'completed';
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type EncounterInsert = Omit<Encounter, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

// One weighted row of a random table. Its weight maps to a slice of a d100 —
// the builder derives each entry's live % and roll range from the weights.
export interface RandomEncounterEntry {
  id: string;               // stable local id (for React keys / reordering)
  name: string;             // result name
  description: string;      // what the DM reads / paraphrases
  weight: number;           // relative weight → roll odds on d100
  rarity: string | null;    // convenience for magic/encounter kinds; maps to weight
  // Encounter-table entries only:
  entryKind?: 'combat' | 'social' | 'either';   // how a rolled encounter resolves
  creatures?: { id: string; note: string | null }[];  // linked monster_statblocks ids
  // Treasure entries:
  coins?: string;          // e.g. "4d6 × 100 gp"
  valuables?: string;      // e.g. "a jewelled reliquary (500 gp)"
  magicItem?: string;      // e.g. "a rare magic item — DM's choice"
  // Magic Item entries (rarity reuses the shared `rarity` field):
  itemType?: string;       // e.g. "Wondrous item", "Weapon (longsword)"
  attunement?: boolean;    // requires attunement
  itemText?: string;       // the item's rules text
  // Wild Magic entries:
  effect?: string;         // the surge effect text
  // Custom entries:
  cardKind?: 'fortune' | 'doom';   // present → a fortune/doom card; absent → plain read-aloud
}

// A random table's kind determines its glyph and (eventually) its roll output.
export type RandomTableKind = 'encounter' | 'treasure' | 'magic' | 'wild' | 'custom';

export type RandomEncounterTable = {
  id: string;
  user_id: string;
  campaign_id: string | null;   // set for campaign-level tables
  world_id: string | null;      // set for world-level templates
  kind: string;                 // RandomTableKind
  name: string;
  subtitle: string | null;      // one-line flavor under the title
  environment: string | null;   // region / biome the table applies to
  die_size: number;             // weighted d100
  description: string | null;
  entries: string | null;       // JSON: RandomEncounterEntry[]
  dm_notes: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type RandomEncounterTableInsert = Omit<RandomEncounterTable, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

// --------------- Session recording & transcription ---------------

export type RecordingStatus = 'recording' | 'uploading' | 'processing' | 'review' | 'applied' | 'failed' | 'cancelled';

// How the DM asked for the chronicle to be written up (session_recordings.settings).
export interface RecordingSettings {
  depth?: 'brief' | 'standard' | 'thorough';
  dropTableTalk?: boolean;      // leave out out-of-character chatter
  asidesToDmNotes?: boolean;    // the DM's asides go to dm_notes only
  keepAudioDays?: number | null; // null = keep forever, 0 = delete after review
  postRecapToDiscord?: boolean;
  tablePcIds?: string[];        // PCs whose players were at the table (not on Discord)
  discord?: DiscordTarget;      // also record this Discord voice channel (the bot does it)
  chronicleMissing?: ('session' | 'people' | 'places')[]; // chronicle parts that couldn't be written (ChroniclePart)
  autoChronicle?: boolean;      // write the chronicle as soon as the transcript is done (cleared once taken on)
  chronicleStartedAt?: string;  // when the automatic write began, so a stalled one can be offered again
}

// --------------- Discord (the bot in bot/ fills these in) ---------------

/** The voice channel a recording asks the bot to join. */
export interface DiscordTarget {
  guildId: string;
  channelId: string;
  channelName: string;
  /** Where to post the player recap afterwards (a text channel), if anywhere. */
  recapChannelId?: string | null;
}

export type DiscordState = 'connecting' | 'recording' | 'finishing' | 'done' | 'failed';

export interface DiscordMember { id: string; name: string; bot?: boolean }
export interface DiscordVoiceChannel { id: string; name: string; members: DiscordMember[] }
export interface DiscordTextChannel { id: string; name: string }
export interface DiscordGuild { id: string; name: string; voice: DiscordVoiceChannel[]; text: DiscordTextChannel[] }

export type DiscordBotStatus = 'offline' | 'connecting' | 'online' | 'error';

export type DiscordBotPresence = {
  id: string;
  user_id: string;
  bot_tag: string | null;
  heartbeat_at: string;                  // refreshed while signed in to Discord
  guilds: DiscordGuild[];
  helper_at?: string | null;             // the helper's last report, signed in or not (0053); null once it quits
  discord_status?: DiscordBotStatus | null;
  voice?: DiscordTarget | null;          // the voice channel it's sitting in outside a recording
  detail?: string | null;                // what it's doing, or why it couldn't
  created_at: string;
  updated_at: string;
};

/** What the DM wants the bot to do, written by the app and obeyed by the bot wherever it runs (0053). */
export type DiscordBotControl = {
  user_id: string;
  online: boolean;
  voice: DiscordTarget | null;
  created_at: string;
  updated_at: string;
};

export type DiscordPost = {
  id: string;
  user_id: string;
  campaign_id: string;
  recording_id: string | null;
  channel_id: string;
  content: string;
  status: 'pending' | 'sent' | 'failed';
  error: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SessionRecording = {
  id: string;
  user_id: string;
  campaign_id: string;
  session_id: string;
  status: RecordingStatus;
  status_detail: string | null;
  started_at: string;
  ended_at: string | null;
  duration_ms: number | null;
  settings: RecordingSettings;
  audio_expires_at: string | null;
  paused_at: string | null;          // set while paused; the bot stops capturing too
  discord_state: DiscordState | null; // null = no Discord for this recording
  discord_detail: string | null;
  created_at: string;
  updated_at: string;
};

export type TrackSource = 'table' | 'discord' | 'upload';
export type TranscriptionStatus = 'pending' | 'submitted' | 'done' | 'failed';

export type RecordingTrack = {
  id: string;
  user_id: string;
  recording_id: string;
  source: TrackSource;
  label: string | null;
  discord_user_id: string | null;
  pc_id: string | null;
  offset_ms: number;            // track start relative to the recording start
  storage_path: string | null;  // the joined full-length file, once assembled
  mime_type: string | null;
  duration_ms: number | null;
  transcription_status: TranscriptionStatus;
  transcription_job_id: string | null;
  created_at: string;
  updated_at: string;
};

export type RecordingChunk = {
  id: string;
  user_id: string;
  track_id: string;
  seq: number;
  storage_path: string;
  start_ms: number;             // relative to the track start
  duration_ms: number | null;
  byte_size: number | null;
  created_at: string;
  updated_at: string;
};

export type TranscriptSegment = {
  id: string;
  user_id: string;
  recording_id: string;
  track_id: string;
  start_ms: number;             // relative to the recording start
  end_ms: number;
  speaker_label: string | null;
  pc_id: string | null;
  is_dm: boolean;
  text: string;
  dropped_as_echo: boolean;
  created_at: string;
  updated_at: string;
};

export type RecordingMoment = {
  id: string;
  user_id: string;
  recording_id: string;
  at_ms: number;
  label: string | null;
  created_at: string;
  updated_at: string;
};

export type SpeakerLink = {
  id: string;
  user_id: string;
  campaign_id: string;
  discord_user_id: string;
  discord_username: string | null;
  pc_id: string | null;
  is_dm: boolean;
  created_at: string;
  updated_at: string;
};

export type PlayerConsent = {
  id: string;
  user_id: string;
  campaign_id: string;
  pc_id: string;
  consented_at: string;
  method: 'in_person' | 'discord' | 'other' | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ProposalStatus = 'pending' | 'accepted' | 'skipped' | 'applied';

export type ChronicleProposal = {
  id: string;
  user_id: string;
  recording_id: string;
  campaign_id: string;
  group_key: string;
  action: Record<string, unknown>;        // ImportAction shape (src/lib/documentImport.ts)
  edits: Record<string, unknown> | null;  // the DM's overrides, applied over `action`
  status: ProposalStatus;
  source_ms: number | null;
  source_quote: string | null;
  source_speaker: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type ChronicleApplied = {
  id: string;
  user_id: string;
  recording_id: string;
  proposal_id: string | null;
  entity_table: string;
  entity_id: string;
  operation: 'create' | 'update';
  before: Record<string, unknown> | null; // row before the update; null for a create
  applied_at: string;
  undone_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SessionEntryEntityType = 'pc' | 'npc' | 'location' | 'faction' | 'lore' | 'hook';

export type EntitySessionEntry = {
  id: string;
  user_id: string;
  campaign_id: string;
  session_id: string;
  recording_id: string | null;
  entity_type: SessionEntryEntityType;
  entity_id: string;
  text: string;
  source_ms: number | null;
  source_quote: string | null;
  created_at: string;
  updated_at: string;
};

export type SessionRecordingInsert = Omit<SessionRecording, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'status' | 'started_at' | 'settings' | 'paused_at' | 'discord_state' | 'discord_detail'>
  & Partial<Pick<SessionRecording, 'status' | 'started_at' | 'settings' | 'paused_at' | 'discord_state' | 'discord_detail'>>;
export type RecordingTrackInsert = Omit<RecordingTrack, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'offset_ms' | 'transcription_status'>
  & Partial<Pick<RecordingTrack, 'offset_ms' | 'transcription_status'>>;
export type RecordingChunkInsert = Omit<RecordingChunk, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type TranscriptSegmentInsert = Omit<TranscriptSegment, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type RecordingMomentInsert = Omit<RecordingMoment, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type SpeakerLinkInsert = Omit<SpeakerLink, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type PlayerConsentInsert = Omit<PlayerConsent, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'consented_at' | 'revoked_at'>
  & Partial<Pick<PlayerConsent, 'consented_at' | 'revoked_at'>>;
export type ChronicleProposalInsert = Omit<ChronicleProposal, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'status' | 'edits'>
  & Partial<Pick<ChronicleProposal, 'status' | 'edits'>>;
export type ChronicleAppliedInsert = Omit<ChronicleApplied, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'applied_at' | 'undone_at'>;
export type EntitySessionEntryInsert = Omit<EntitySessionEntry, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
export type DiscordPostInsert = Omit<DiscordPost, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'status' | 'error' | 'sent_at'>;
export type SubmoduleInsert = Omit<Submodule, "id" | "user_id" | "created_at" | "updated_at">;
export type SceneInsert = Omit<Scene, "id" | "user_id" | "created_at" | "updated_at" | "read_aloud"> & { read_aloud?: string | null };
export type ModuleSheetInsert = Omit<ModuleSheet, "id" | "user_id" | "created_at" | "updated_at">;

// --------------- Supabase Database type (used by createClient<Database>) ---------------

export interface Database {
  public: {
    Tables: {
      worlds: {
        Row: DbWorld;
        Insert: Omit<DbWorld, 'id' | 'created_at' | 'updated_at' | 'calendar_months'> & { id?: string; calendar_months?: Json | null };
        Update: Partial<Omit<DbWorld, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      campaigns: {
        Row: Campaign;
        Insert: CampaignInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Campaign, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      campaign_npcs: {
        Row: CampaignNPC;
        Insert: Omit<CampaignNPC, 'added_at'> & { added_at?: string };
        Update: Partial<CampaignNPC>;
        Relationships: [];
      };
      campaign_locations: {
        Row: CampaignLocation;
        Insert: Omit<CampaignLocation, 'added_at'> & { added_at?: string };
        Update: Partial<CampaignLocation>;
        Relationships: [];
      };
      campaign_lore: {
        Row: CampaignLoreLink;
        Insert: Omit<CampaignLoreLink, 'added_at'> & { added_at?: string };
        Update: Partial<CampaignLoreLink>;
        Relationships: [];
      };
      sessions: {
        Row: Session;
        Insert: SessionInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Session, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      player_characters: {
        Row: PlayerCharacter;
        Insert: PlayerCharacterInsert & { id?: string; user_id: string };
        Update: Partial<Omit<PlayerCharacter, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      npcs: {
        Row: NPC;
        Insert: NPCInsert & { id?: string; user_id: string };
        Update: Partial<Omit<NPC, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      locations: {
        Row: Location;
        Insert: LocationInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Location, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      factions: {
        Row: Faction;
        Insert: FactionInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Faction, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      hooks: {
        Row: Hook;
        Insert: Omit<Hook, 'id' | 'created_at' | 'updated_at' | HookExtras> & Partial<Pick<Hook, HookExtras>> & { id?: string };
        Update: Partial<Omit<Hook, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      ideas: {
        Row: Idea;
        Insert: Omit<Idea, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<Idea, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      lore_entries: {
        Row: LoreEntry;
        Insert: Omit<LoreEntry, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<LoreEntry, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      timeline_events: {
        Row: TimelineEvent;
        Insert: Omit<TimelineEvent, 'id' | 'created_at' | 'updated_at' | 'day'> & { id?: string; day?: number | null };
        Update: Partial<Omit<TimelineEvent, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      modules: {
        Row: Module;
        Insert: Omit<Module, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<Module, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      module_dependencies: {
        Row: ModuleDependency;
        Insert: Omit<ModuleDependency, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<ModuleDependency, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      submodule_dependencies: {
        Row: SubmoduleDependency;
        Insert: Omit<SubmoduleDependency, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<SubmoduleDependency, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      character_relationships: {
        Row: CharacterRelationship;
        Insert: Omit<CharacterRelationship, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<CharacterRelationship, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      submodules: {
        Row: Submodule;
        Insert: Omit<Submodule, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<Submodule, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      scenes: {
        Row: Scene;
        Insert: SceneInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Scene, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      module_sheets: {
        Row: ModuleSheet;
        Insert: Omit<ModuleSheet, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<ModuleSheet, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      monster_statblocks: {
        Row: MonsterStatblock;
        Insert: Omit<MonsterStatblock, 'id' | 'created_at' | 'updated_at' | 'spellcasting'> & { id?: string; spellcasting?: Spellcasting | null };
        Update: Partial<Omit<MonsterStatblock, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      encounters: {
        Row: Encounter;
        Insert: Omit<Encounter, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<Encounter, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      random_encounter_tables: {
        Row: RandomEncounterTable;
        Insert: Omit<RandomEncounterTable, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<RandomEncounterTable, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      session_recordings: {
        Row: SessionRecording;
        Insert: SessionRecordingInsert & { id?: string; user_id: string };
        Update: Partial<Omit<SessionRecording, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      recording_tracks: {
        Row: RecordingTrack;
        Insert: RecordingTrackInsert & { id?: string; user_id: string };
        Update: Partial<Omit<RecordingTrack, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      recording_chunks: {
        Row: RecordingChunk;
        Insert: RecordingChunkInsert & { id?: string; user_id: string };
        Update: Partial<Omit<RecordingChunk, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      transcript_segments: {
        Row: TranscriptSegment;
        Insert: TranscriptSegmentInsert & { id?: string; user_id: string };
        Update: Partial<Omit<TranscriptSegment, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      recording_moments: {
        Row: RecordingMoment;
        Insert: RecordingMomentInsert & { id?: string; user_id: string };
        Update: Partial<Omit<RecordingMoment, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      speaker_links: {
        Row: SpeakerLink;
        Insert: SpeakerLinkInsert & { id?: string; user_id: string };
        Update: Partial<Omit<SpeakerLink, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      player_consents: {
        Row: PlayerConsent;
        Insert: PlayerConsentInsert & { id?: string; user_id: string };
        Update: Partial<Omit<PlayerConsent, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      chronicle_proposals: {
        Row: ChronicleProposal;
        Insert: ChronicleProposalInsert & { id?: string; user_id: string };
        Update: Partial<Omit<ChronicleProposal, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      chronicle_applied: {
        Row: ChronicleApplied;
        Insert: ChronicleAppliedInsert & { id?: string; user_id: string };
        Update: Partial<Omit<ChronicleApplied, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      entity_session_entries: {
        Row: EntitySessionEntry;
        Insert: EntitySessionEntryInsert & { id?: string; user_id: string };
        Update: Partial<Omit<EntitySessionEntry, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      handouts: {
        Row: Handout;
        Insert: HandoutInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Handout, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      treasury_entries: {
        Row: TreasuryEntry;
        Insert: Omit<TreasuryEntry, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<TreasuryEntry, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      player_pages: {
        Row: PlayerPageLink;
        Insert: Omit<PlayerPageLink, 'created_at' | 'updated_at' | 'enabled' | 'show_next_session' | 'show_world_date' | 'show_treasury' | 'show_house_rules'> & Partial<Pick<PlayerPageLink, 'enabled' | 'show_next_session' | 'show_world_date' | 'show_treasury'>>;
        Update: Partial<Pick<PlayerPageLink, 'token' | 'enabled' | 'show_next_session' | 'show_world_date' | 'show_treasury' | 'show_house_rules'>>;
        Relationships: [];
      };
      player_shares: {
        Row: PlayerShare;
        Insert: Omit<PlayerShare, 'created_at'>;
        Update: never;
        Relationships: [];
      };
      items: {
        Row: Item;
        Insert: ItemInsert & { id?: string; user_id: string };
        Update: Partial<Omit<Item, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      item_holdings: {
        Row: ItemHolding;
        Insert: ItemHoldingInsert & { id?: string; user_id: string };
        Update: Partial<Omit<ItemHolding, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      trash: {
        Row: TrashRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      discord_bot_presence: {
        Row: DiscordBotPresence;
        Insert: Omit<DiscordBotPresence, 'id' | 'created_at' | 'updated_at'> & { id?: string };
        Update: Partial<Omit<DiscordBotPresence, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
      discord_bot_control: {
        Row: DiscordBotControl;
        Insert: { user_id: string; online?: boolean; voice?: DiscordTarget | null };
        Update: Partial<Pick<DiscordBotControl, 'online' | 'voice'>>;
        Relationships: [];
      };
      discord_posts: {
        Row: DiscordPost;
        Insert: DiscordPostInsert & { id?: string; user_id: string };
        Update: Partial<Omit<DiscordPost, 'id' | 'created_at' | 'updated_at'>>;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      player_page: {
        Args: { p_token: string };
        Returns: PlayerPageData | null;
      };
      restore_deleted: { Args: { p_batch: number }; Returns: number };
      restore_record: { Args: { p_table: string; p_id: string }; Returns: number };
      deleted_items: { Args: Record<PropertyKey, never>; Returns: DeletedItem[] };
      purge_deleted: { Args: { p_batch?: number }; Returns: { bucket: string; path: string }[] };
    };
    Enums: { [_ in never]: never };
  };
}
