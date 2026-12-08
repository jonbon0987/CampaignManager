-- ============================================================
-- Spells and cantrips on a stat sheet
-- ============================================================
-- A stat sheet's traits, actions, bonus actions, reactions, legendary and
-- lair actions stay in monster_statblocks.content, each under its own heading
-- ("### Actions"); that needs no change here. Spells get a column of their own
-- so they can be ticked off at the table:
--
--   monster_statblocks.spellcasting   how the creature casts and what:
--     { "ability": "int" | "wis" | "cha" | null,
--       "save_dc": 14, "attack": 6,
--       "slots":  [{ "level": 1, "max": 4, "used": 1 }, …],
--       "spells": [{ "id": "k3f9a2", "name": "Fireball", "level": 3,
--                    "uses": 2, "used": 0 }, …] }
--     A spell's "uses" is how many times it can be cast before a rest (null:
--     at will, or from that level's slots); "used" is how many are ticked off.
--     Null when the creature casts nothing. Shaped by lib/spellcasting.
-- ============================================================

alter table public.monster_statblocks add column if not exists spellcasting jsonb;

alter table public.monster_statblocks drop constraint if exists monster_statblocks_spellcasting_shape_chk;
alter table public.monster_statblocks add constraint monster_statblocks_spellcasting_shape_chk
  check (spellcasting is null or (
    jsonb_typeof(spellcasting) = 'object'
    and jsonb_typeof(coalesce(spellcasting -> 'spells', '[]'::jsonb)) = 'array'
    and jsonb_array_length(coalesce(spellcasting -> 'spells', '[]'::jsonb)) <= 150
    and jsonb_typeof(coalesce(spellcasting -> 'slots', '[]'::jsonb)) = 'array'
    and jsonb_array_length(coalesce(spellcasting -> 'slots', '[]'::jsonb)) <= 9
    and pg_column_size(spellcasting) <= 65536
  )) not valid;
