-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

grant select on dashboard_staff to anon, authenticated, service_role;
grant select on dashboard_calendar_links to anon, authenticated, service_role;
grant select on dashboard_pco_time_rules to anon, authenticated, service_role;
grant select, insert, delete on clipboard_items to anon, authenticated, service_role;
