-- ============================================================
-- Tabs on the NPC and location sheets
-- ============================================================
-- Each tab is a field of its own, where it used to be a paragraph somewhere in
-- the description or the DM notes. All are Markdown but economy_theme, and all
-- are the DM's: player_page() sends none of them.
--
--   npcs.personality           How they come across.
--   npcs.ideals                What they believe in.
--   npcs.flaws                 What trips them up.
--   npcs.roleplay_notes        How to play them at the table.
--
--   locations.population_notes Who lives there (locations.population stays the
--                              number: "~12,000").
--   locations.economy_theme    The economy in a few words: "Mining town".
--   locations.economy          Trade, goods, guilds, who holds the money.
--   locations.religion         Faiths, temples, holy days.
--   locations.defenses         Walls, garrison, wards.
--   locations.key_locations    Spots worth a line but not an entry of their own.
--                              (Places with an entry are linked by parent_id.)
-- ============================================================

alter table public.npcs add column if not exists personality text;
alter table public.npcs add column if not exists ideals text;
alter table public.npcs add column if not exists flaws text;
alter table public.npcs add column if not exists roleplay_notes text;

alter table public.locations add column if not exists population_notes text;
alter table public.locations add column if not exists economy_theme text;
alter table public.locations add column if not exists economy text;
alter table public.locations add column if not exists religion text;
alter table public.locations add column if not exists defenses text;
alter table public.locations add column if not exists key_locations text;

-- Lengths match src/lib/fieldLimits.ts.
alter table public.npcs drop constraint if exists npcs_personality_len_chk;
alter table public.npcs add constraint npcs_personality_len_chk check (char_length(personality) <= 8000) not valid;
alter table public.npcs drop constraint if exists npcs_ideals_len_chk;
alter table public.npcs add constraint npcs_ideals_len_chk check (char_length(ideals) <= 8000) not valid;
alter table public.npcs drop constraint if exists npcs_flaws_len_chk;
alter table public.npcs add constraint npcs_flaws_len_chk check (char_length(flaws) <= 8000) not valid;
alter table public.npcs drop constraint if exists npcs_roleplay_notes_len_chk;
alter table public.npcs add constraint npcs_roleplay_notes_len_chk check (char_length(roleplay_notes) <= 8000) not valid;

alter table public.locations drop constraint if exists locations_population_notes_len_chk;
alter table public.locations add constraint locations_population_notes_len_chk check (char_length(population_notes) <= 8000) not valid;
alter table public.locations drop constraint if exists locations_economy_theme_len_chk;
alter table public.locations add constraint locations_economy_theme_len_chk check (char_length(economy_theme) <= 120) not valid;
alter table public.locations drop constraint if exists locations_economy_len_chk;
alter table public.locations add constraint locations_economy_len_chk check (char_length(economy) <= 8000) not valid;
alter table public.locations drop constraint if exists locations_religion_len_chk;
alter table public.locations add constraint locations_religion_len_chk check (char_length(religion) <= 8000) not valid;
alter table public.locations drop constraint if exists locations_defenses_len_chk;
alter table public.locations add constraint locations_defenses_len_chk check (char_length(defenses) <= 8000) not valid;
alter table public.locations drop constraint if exists locations_key_locations_len_chk;
alter table public.locations add constraint locations_key_locations_len_chk check (char_length(key_locations) <= 8000) not valid;
