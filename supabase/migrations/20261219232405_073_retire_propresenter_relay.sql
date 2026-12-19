-- 073: Retire the ProPresenter relay.
--
-- Crew type runtimes in by hand from now on (decided 2026-12-19). The relay's
-- saves had been failing since migration 016 anyway: it upserted on
-- (sunday_id, field_id), but runtimes are now per-event rows and that unique
-- index is partial, so every relay write errored.
--
-- 1. Close the temporary "relay allowance" that 072 left on runtime_values and
--    sundays, restoring the normal rule: writes need a Sunday Ops sign-in.
-- 2. Revoke the relay's device token.
--
-- The app's manual runtime entry writes runtime_values with the user's
-- session, so it is unaffected. The unused relay columns on runtime_fields
-- (host, port, clock_number, pull_day, pull_time, countdown_target) are kept.

drop policy if exists "relay allowance insert" on public.runtime_values;
drop policy if exists "relay allowance update" on public.runtime_values;
drop policy if exists "relay allowance insert" on public.sundays;

create policy "signed_in insert" on public.runtime_values
  for insert to anon, authenticated
  with check ((select app_private.require_signed_in()));
create policy "signed_in update" on public.runtime_values
  for update to anon, authenticated
  using ((select app_private.require_signed_in()))
  with check ((select app_private.require_signed_in()));
create policy "signed_in insert" on public.sundays
  for insert to anon, authenticated
  with check ((select app_private.require_signed_in()));

update app_private.device_tokens
   set revoked_at = now()
 where name = 'ProPresenter relay' and revoked_at is null;
