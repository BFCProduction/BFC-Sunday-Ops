-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

-- Restore a row-visibility SELECT policy so filtered UPDATE/DELETE (WHERE id=…)
-- can locate rows. ical_url stays hidden by the column-level GRANT (not by RLS),
-- so this does not expose the secret URL.
create policy "read calendar links" on dashboard_calendar_links for select using (true);
