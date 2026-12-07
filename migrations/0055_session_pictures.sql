-- ============================================================
-- Pictures kept on a session
-- ============================================================
-- A handout was kept on a scene. The assistant can now make a picture of
-- something that happened in a session ("show me what Kutter did last
-- session"), and that picture belongs to the session, not to a scene. It shows
-- in a Pictures strip on the session's page and can go on the player page like
-- any handout.
--
--   handouts.session_id   the session the picture is kept on. A handout is
--                         kept on a scene or on a session; scene_id was
--                         already optional.
--
-- player_page() lists shared handouts by id, so it needs no change.
-- ============================================================

alter table public.handouts
  add column if not exists session_id uuid references public.sessions(id) on delete cascade;

create index if not exists handouts_session_id_idx on public.handouts(session_id);
