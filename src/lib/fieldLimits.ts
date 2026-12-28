// src/lib/fieldLimits.ts
// -----------------------------------------------------------
// Single source of truth for per-field length/range limits.
//
// These values are enforced in THREE places, which must stay in sync:
//   1. Client inputs   — `maxLength` + live counters (see limitFor / rangeFor)
//   2. Write layer     — validateFieldLimits() runs in every db.ts upsert,
//                        catching manual, AI-generated, and imported writes
//                        with a friendly message (surfaced via toast).
//   3. Database        — CHECK constraints in
//                        migrations/0028_field_length_constraints.sql, which is
//                        GENERATED from this file. After changing a limit here,
//                        regenerate it: `npm run migrate:gen-constraints`
//                        (CI can verify with `-- --check`). Never hand-edit the
//                        migration.
// -----------------------------------------------------------

/** Length tiers. Every text column maps to exactly one of these. */
export const LIMIT = {
  /** Enum-ish single tokens: status, type, category, tag. */
  TAG: 60,
  /** Short names / titles / short descriptors. */
  NAME: 120,
  /** One-line taglines and edge labels. */
  TAGLINE: 240,
  /** Stat lines: comma-separated senses, skills, immunities, etc. */
  STATLINE: 500,
  /** Prose blocks: descriptions, notes, agendas, hooks. */
  PROSE: 8_000,
  /** Long document bodies: markdown content, module/session bodies. */
  BODY: 40_000,
} as const;

/**
 * Per-table text column → max character length.
 * Columns not listed here (ids, FKs, timestamps, JSON blobs) are unconstrained.
 */
export const TEXT_LIMITS: Record<string, Record<string, number>> = {
  worlds: {
    name: LIMIT.NAME,
    tagline: LIMIT.TAGLINE,
    era: LIMIT.NAME,
    calendar: LIMIT.NAME,
  },
  campaigns: {
    name: LIMIT.NAME,
    description: LIMIT.PROSE,
    title: LIMIT.NAME,
    plot_summary: LIMIT.PROSE,
    major_characters: LIMIT.PROSE,
    world_info: LIMIT.PROSE,
    party: LIMIT.TAGLINE,
    last_played: LIMIT.NAME,
  },
  sessions: {
    summary: LIMIT.BODY,
    combats: LIMIT.BODY,
    loot_rewards: LIMIT.BODY,
    hooks_notes: LIMIT.PROSE,
    dm_notes: LIMIT.BODY,
    title: LIMIT.NAME,
    prep_notes: LIMIT.BODY,
    player_recap: LIMIT.BODY,
  },
  items: {
    name: LIMIT.NAME,
    item_type: LIMIT.TAG,
    rarity: LIMIT.TAG,
    attunement_note: LIMIT.NAME,
    value: LIMIT.NAME,
    description: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
    image_path: LIMIT.STATLINE,
  },
  item_holdings: {
    note: LIMIT.TAGLINE,
  },
  treasury_entries: {
    note: LIMIT.TAGLINE,
  },
  player_characters: {
    character_name: LIMIT.NAME,
    player_name: LIMIT.NAME,
    race: LIMIT.NAME,
    class: LIMIT.NAME,
    background: LIMIT.PROSE, // free-form history prose (edited via SlashField), not the 5e label
    story_hooks: LIMIT.PROSE,
    key_npcs: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
    portrait_path: LIMIT.STATLINE,
    sheet_url: LIMIT.STATLINE,
  },
  campaign_npcs: {
    disposition: LIMIT.NAME,
  },
  npcs: {
    name: LIMIT.NAME,
    role: LIMIT.NAME,
    affiliation: LIMIT.NAME,
    description: LIMIT.PROSE,
    hooks_motivations: LIMIT.PROSE,
    personality: LIMIT.PROSE,
    ideals: LIMIT.PROSE,
    flaws: LIMIT.PROSE,
    roleplay_notes: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
    location: LIMIT.NAME,
    disposition: LIMIT.NAME,
    portrait_path: LIMIT.STATLINE,
  },
  locations: {
    name: LIMIT.NAME,
    region: LIMIT.NAME,
    location_type: LIMIT.TAG,
    population: LIMIT.NAME,
    population_notes: LIMIT.PROSE,
    economy_theme: LIMIT.NAME,
    economy: LIMIT.PROSE,
    religion: LIMIT.PROSE,
    defenses: LIMIT.PROSE,
    key_locations: LIMIT.PROSE,
    status: LIMIT.TAG,
    history: LIMIT.PROSE,
    description: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
    read_aloud: LIMIT.PROSE,
    map_path: LIMIT.STATLINE,
  },
  factions: {
    name: LIMIT.NAME,
    faction_type: LIMIT.TAG,
    overview: LIMIT.PROSE,
    key_figures: LIMIT.PROSE,
    agenda: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
  },
  hooks: {
    title: LIMIT.NAME,
    category: LIMIT.TAG,
    description: LIMIT.PROSE,
    state: LIMIT.TAG,
    dm_only_notes: LIMIT.PROSE,
    clock_label: LIMIT.NAME,
    player_text: LIMIT.PROSE,
  },
  ideas: {
    text: LIMIT.PROSE,
    tag: LIMIT.TAG,
  },
  lore_entries: {
    title: LIMIT.NAME,
    category: LIMIT.TAG,
    content: LIMIT.BODY,
  },
  timeline_events: {
    title: LIMIT.NAME,
    description: LIMIT.PROSE,
    display_date: LIMIT.NAME,
    event_type: LIMIT.TAG,
    era: LIMIT.NAME,
  },
  modules: {
    chapter: LIMIT.TAG,
    title: LIMIT.NAME,
    synopsis: LIMIT.PROSE,
    encounters: LIMIT.BODY,
    rewards: LIMIT.BODY,
    dm_notes: LIMIT.BODY,
  },
  character_relationships: {
    label: LIMIT.TAGLINE,
  },
  submodules: {
    title: LIMIT.NAME,
    submodule_type: LIMIT.TAG,
    summary: LIMIT.PROSE,
    content: LIMIT.BODY,
    dm_notes: LIMIT.BODY,
  },
  scenes: {
    title: LIMIT.NAME,
    scene_type: LIMIT.TAG,
    summary: LIMIT.PROSE,
    content: LIMIT.BODY,
    dm_notes: LIMIT.BODY,
    read_aloud: LIMIT.PROSE,
  },
  module_sheets: {
    title: LIMIT.NAME,
    sheet_type: LIMIT.TAG,
    content: LIMIT.BODY,
    dm_notes: LIMIT.BODY,
  },
  monster_statblocks: {
    name: LIMIT.NAME,
    creature_type: LIMIT.TAG,
    challenge_rating: LIMIT.NAME,
    ac_descriptor: LIMIT.NAME,
    hit_dice: LIMIT.NAME,
    speed: LIMIT.NAME,
    saving_throws: LIMIT.STATLINE,
    skills: LIMIT.STATLINE,
    damage_immunities: LIMIT.STATLINE,
    damage_resistances: LIMIT.STATLINE,
    condition_immunities: LIMIT.STATLINE,
    senses: LIMIT.STATLINE,
    languages: LIMIT.STATLINE,
    content: LIMIT.BODY,
    dm_notes: LIMIT.PROSE,
    tags: LIMIT.STATLINE,
  },
  encounters: {
    name: LIMIT.NAME,
    description: LIMIT.PROSE,
    environment: LIMIT.TAG,
    difficulty: LIMIT.TAG,
    dm_notes: LIMIT.PROSE,
  },
  random_encounter_tables: {
    name: LIMIT.NAME,
    subtitle: LIMIT.TAGLINE,
    environment: LIMIT.TAG,
    description: LIMIT.PROSE,
    dm_notes: LIMIT.PROSE,
  },
  module_dependencies: {
    label: LIMIT.TAGLINE,
  },
  submodule_dependencies: {
    label: LIMIT.TAGLINE,
  },
  // Session recording & transcription (migration 0032).
  session_recordings: {
    status_detail: LIMIT.STATLINE,
    discord_detail: LIMIT.STATLINE,
  },
  discord_bot_presence: {
    bot_tag: LIMIT.NAME,
  },
  discord_posts: {
    channel_id: LIMIT.TAG,
    content: LIMIT.PROSE,
    error: LIMIT.STATLINE,
  },
  recording_tracks: {
    label: LIMIT.NAME,
    discord_user_id: LIMIT.TAG,
    storage_path: LIMIT.STATLINE,
    mime_type: LIMIT.TAG,
    transcription_job_id: LIMIT.NAME,
  },
  recording_chunks: {
    storage_path: LIMIT.STATLINE,
  },
  handouts: {
    title: LIMIT.NAME,
    image_path: LIMIT.STATLINE,
  },
  transcript_segments: {
    speaker_label: LIMIT.NAME,
    text: LIMIT.PROSE,
  },
  recording_moments: {
    label: LIMIT.TAGLINE,
  },
  speaker_links: {
    discord_user_id: LIMIT.TAG,
    discord_username: LIMIT.NAME,
  },
  chronicle_proposals: {
    group_key: LIMIT.TAG,
    source_quote: LIMIT.PROSE,
    source_speaker: LIMIT.NAME,
  },
  chronicle_applied: {
    entity_table: LIMIT.TAG,
  },
  entity_session_entries: {
    text: LIMIT.PROSE,
    source_quote: LIMIT.PROSE,
  },
};

/**
 * Per-table numeric column → [min, max] inclusive range.
 * Applied to number-typed inputs and validated on write.
 */
export const NUMBER_RANGES: Record<string, Record<string, [number, number]>> = {
  worlds: {
    year: [-99_999, 99_999],
  },
  sessions: {
    session_number: [0, 9_999],
  },
  player_characters: {
    level: [1, 20],
    max_hp: [1, 999],
    armor_class: [1, 40],
    passive_perception: [1, 40],
    passive_insight: [1, 40],
    passive_investigation: [1, 40],
    spell_save_dc: [1, 40],
    xp: [0, 999_999],
  },
  npcs: {
    first_session: [0, 9_999],
  },
  item_holdings: {
    quantity: [1, 9_999],
  },
  treasury_entries: {
    cp: [-9_999_999, 9_999_999],
    sp: [-9_999_999, 9_999_999],
    ep: [-9_999_999, 9_999_999],
    gp: [-9_999_999, 9_999_999],
    pp: [-9_999_999, 9_999_999],
  },
  hooks: {
    last_updated_session: [0, 9_999],
    clock_filled: [0, 8],
  },
  modules: {
    played_session: [0, 9_999],
  },
  timeline_events: {
    year: [-99_999, 99_999],
    day: [1, 16_000],
  },
  monster_statblocks: {
    armor_class: [0, 99],
    hit_points: [0, 99_999],
    str: [1, 99],
    dex: [1, 99],
    con: [1, 99],
    int: [1, 99],
    wis: [1, 99],
    cha: [1, 99],
  },
  encounters: {
    party_size: [1, 99],
    party_level: [1, 99],
  },
};

/** Max character length for a given table.column, or undefined if unconstrained. */
/**
 * A field's character counter appears once it's this full, so a finished page
 * doesn't read as a column of "0 / 8,000" counters.
 */
export const COUNTER_FROM = 0.8;

/** Whether a field this long, against this limit, shows its counter. */
export const showCounter = (count: number, limit: number) => count >= limit * COUNTER_FROM;

export function limitFor(table: string, column: string): number | undefined {
  return TEXT_LIMITS[table]?.[column];
}

/** [min, max] range for a numeric table.column, or undefined if unconstrained. */
export function rangeFor(table: string, column: string): [number, number] | undefined {
  return NUMBER_RANGES[table]?.[column];
}

/** Minimum for a numeric table.column, or undefined — ergonomic for `<input min>`. */
export function minFor(table: string, column: string): number | undefined {
  return NUMBER_RANGES[table]?.[column]?.[0];
}

/** Maximum for a numeric table.column, or undefined — ergonomic for `<input max>`. */
export function maxFor(table: string, column: string): number | undefined {
  return NUMBER_RANGES[table]?.[column]?.[1];
}

/** Human-friendly label for a column, e.g. "dm_notes" → "DM notes". */
export function fieldLabel(column: string): string {
  if (column === 'dm_notes' || column === 'dm_only_notes') return 'DM notes';
  const words = column.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Thrown when a value violates its configured limit. Message is user-facing. */
export class FieldLimitError extends Error {
  table: string;
  column: string;

  constructor(table: string, column: string, message: string) {
    super(message);
    this.name = 'FieldLimitError';
    this.table = table;
    this.column = column;
  }
}

/**
 * Validate an insert/update payload against the configured limits for `table`.
 * Throws FieldLimitError (user-facing message) on the first violation.
 * No-op for tables/columns without configured limits.
 */
export function validateFieldLimits(table: string, data: Record<string, unknown>): void {
  const textLimits = TEXT_LIMITS[table];
  if (textLimits) {
    for (const [column, max] of Object.entries(textLimits)) {
      const value = data[column];
      if (typeof value === 'string' && value.length > max) {
        throw new FieldLimitError(
          table,
          column,
          `${fieldLabel(column)} is too long (${value.length.toLocaleString()} / ${max.toLocaleString()} characters). Please shorten it.`,
        );
      }
    }
  }

  const ranges = NUMBER_RANGES[table];
  if (ranges) {
    for (const [column, [min, max]] of Object.entries(ranges)) {
      const value = data[column];
      if (typeof value === 'number' && Number.isFinite(value) && (value < min || value > max)) {
        throw new FieldLimitError(
          table,
          column,
          `${fieldLabel(column)} must be between ${min.toLocaleString()} and ${max.toLocaleString()}.`,
        );
      }
    }
  }
}
