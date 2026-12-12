-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

-- Storage bucket for community-clipboard file uploads (public read, 25MB cap).
insert into storage.buckets (id, name, public, file_size_limit)
values ('clipboard-files', 'clipboard-files', true, 26214400)
on conflict (id) do nothing;

create policy "clipboard files upload" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'clipboard-files');
create policy "clipboard files read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'clipboard-files');
create policy "clipboard files delete" on storage.objects
  for delete to anon, authenticated using (bucket_id = 'clipboard-files');

-- Hourly prune: drop expired clipboard rows and any bucket files older than 48h.
create extension if not exists pg_cron;
select cron.schedule(
  'prune-clipboard',
  '0 * * * *',
  $$
    delete from clipboard_items where expires_at < now();
    delete from storage.objects where bucket_id = 'clipboard-files' and created_at < now() - interval '48 hours';
  $$
);
