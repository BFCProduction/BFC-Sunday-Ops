-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

alter table dashboard_calendar_links drop constraint if exists dashboard_calendar_links_pco_id_key;
alter table dashboard_calendar_links add column if not exists label text;

drop view if exists dashboard_calendar_links_public;
create view dashboard_calendar_links_public
  with (security_invoker = false) as
  select id, pco_id, person_name, label, color, active, created_at
  from dashboard_calendar_links;
grant select on dashboard_calendar_links_public to anon, authenticated;

grant select (id, pco_id, person_name, label, color, active, created_at)
  on dashboard_calendar_links to anon, authenticated;
