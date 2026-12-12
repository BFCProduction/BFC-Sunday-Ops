-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

-- Column-level SELECT on everything EXCEPT the secret ical_url. This lets the
-- client filter (WHERE pco_id=…), upsert, update, and delete, while ical_url
-- stays unreadable through the public key.
grant select (id, pco_id, person_name, color, active, created_at)
  on dashboard_calendar_links to anon, authenticated;
