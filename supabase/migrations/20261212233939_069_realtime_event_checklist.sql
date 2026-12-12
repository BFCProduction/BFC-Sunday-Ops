-- 069: publish the live event checklist tables to Supabase Realtime.
--
-- The Checklist screen subscribes to postgres_changes on
-- event_checklist_completions and event_checklist_items, but the
-- supabase_realtime publication only ever contained the legacy
-- checklist_completions / checklist_items tables. Realtime therefore sent
-- nothing, and other users' checks only appeared after a full page reload.
--
-- RLS on both tables is a single `public_all` policy (USING true), and anon
-- has SELECT, so the anon-key realtime connection the app uses can receive
-- these rows. No grant or policy changes here.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'event_checklist_completions'
  ) then
    alter publication supabase_realtime add table public.event_checklist_completions;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'event_checklist_items'
  ) then
    alter publication supabase_realtime add table public.event_checklist_items;
  end if;
end $$;

-- Rollback:
--   alter publication supabase_realtime drop table public.event_checklist_completions;
--   alter publication supabase_realtime drop table public.event_checklist_items;
