-- 071: run sync-monday-status every 15 minutes.
--
-- The cron call authenticates with a random secret kept only in Vault
-- (`monday_sync_cron_secret`, generated here on first run). The edge function
-- checks it with check_monday_sync_cron_secret(), which only service_role can
-- execute, so the secret never leaves the database.

create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'monday_sync_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'monday_sync_cron_secret', 'x-cron-secret for the sync-monday-status edge function');
  end if;
end $$;

create or replace function public.check_monday_sync_cron_secret(provided text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(provided is not null and provided = (
    select decrypted_secret from vault.decrypted_secrets where name = 'monday_sync_cron_secret'
  ), false)
$$;

revoke all on function public.check_monday_sync_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_monday_sync_cron_secret(text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'sync-monday-status';
select cron.schedule('sync-monday-status', '*/15 * * * *', $cron$
  select net.http_post(
    url := 'https://jrvootvytlzrymwoufzu.supabase.co/functions/v1/sync-monday-status',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'monday_sync_cron_secret')
    ),
    body := '{}'::jsonb
  )
$cron$);
