-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

alter table dashboard_calendar_links
  add constraint dashboard_calendar_links_pco_id_key unique (pco_id);

drop policy if exists "read calendar links" on dashboard_calendar_links;
revoke select on dashboard_calendar_links from anon, authenticated;

create or replace view dashboard_calendar_links_public
  with (security_invoker = false) as
  select id, pco_id, person_name, color, active, created_at
  from dashboard_calendar_links;
grant select on dashboard_calendar_links_public to anon, authenticated;

grant insert, update, delete on dashboard_calendar_links to anon, authenticated;
create policy "insert calendar link" on dashboard_calendar_links for insert with check (true);
create policy "update calendar link" on dashboard_calendar_links for update using (true) with check (true);
create policy "delete calendar link" on dashboard_calendar_links for delete using (true);
