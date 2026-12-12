-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

-- storage.objects can't be deleted directly (a guard trigger blocks it), which
-- would abort the whole cron transaction. Prune only the expired rows here;
-- file objects are cleaned via the Storage API (client prune + edge function).
select cron.unschedule('prune-clipboard');
select cron.schedule(
  'prune-clipboard',
  '0 * * * *',
  $$ delete from clipboard_items where expires_at < now(); $$
);
