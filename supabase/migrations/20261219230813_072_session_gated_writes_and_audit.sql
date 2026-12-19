-- 072: Browser writes need a live Sunday Ops sign-in, and every change is logged.
--
-- Before this migration the browser's public anon key could insert, update,
-- delete and TRUNCATE most tables with no sign-in at all: the app's Planning
-- Center login was only checked by edge functions, never by the database.
--
-- How the database now knows who is calling:
--   * The web app sends its Sunday Ops session token on every REST request as
--     the `x-session-token` header (src/lib/supabase.ts). PostgREST exposes
--     request headers to SQL as current_setting('request.headers').
--   * app_private.current_app_user() looks that token up in user_sessions
--     (must not be expired) and returns the user and their access level.
--   * Non-browser writers that can't sign in (the ProPresenter relay Mac) send
--     a device token instead. Only its SHA-256 hash is stored, in
--     app_private.device_tokens, and it acts with "user" access.
--
-- Rules (row level security):
--   * Reads are unchanged: anything the app could read before, it still reads.
--   * Event-day tables (checklists, issues, runtimes, service records, events)
--     can be written by any signed-in user. Deleting issues, issue photos,
--     events, sundays and service records needs Admin.
--   * Configuration tables (Settings, templates, input lists, intercom,
--     workbooks, runtime fields, weather config) need Admin, matching the
--     screens that already hide those controls from non-admins.
--   * Legacy tables only written by service-role scripts lose browser writes.
--   * A write without a valid session fails loudly ("Sign in to Sunday Ops
--     again...") instead of silently changing nothing.
--   * TRUNCATE, REFERENCES and TRIGGER are revoked from anon/authenticated on
--     every public table, now and for tables created later.
--   * Service-role scripts, GitHub Actions and edge functions bypass RLS and
--     are unaffected.
--
-- Audit: app_private.change_log gets one row per insert/update/delete on the
-- gated tables (who, when, table, row id, and the changed values). It is not
-- reachable through the public API; read it in the Supabase SQL editor.
--
-- Not covered here (follow-ups): Storage bucket policies, the separate
-- "BFC Production Dashboard" tables (clipboard_items, dashboard_*), and read
-- access to sensitive tables.

-- ─────────────────────────────────────────────────────────────────────────────
-- Identity helpers
-- ─────────────────────────────────────────────────────────────────────────────

create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to anon, authenticated, service_role;

create table if not exists app_private.device_tokens (
  token_hash  text primary key,          -- hex SHA-256 of the token
  name        text not null,             -- shown in change_log, e.g. 'ProPresenter relay'
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
revoke all on app_private.device_tokens from public, anon, authenticated;

create or replace function app_private.request_header(name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(nullif(current_setting('request.headers', true), '')::json ->> lower(name), '')
$$;

-- Run in the SQL editor: select app_private.create_device_token('ProPresenter relay');
-- Returns the token once (only its hash is kept). Revoke with:
--   update app_private.device_tokens set revoked_at = now() where name = 'ProPresenter relay';
create or replace function app_private.create_device_token(device_name text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into app_private.device_tokens (token_hash, name)
  values (encode(sha256(convert_to(token, 'UTF8')), 'hex'), device_name);
  return token;
end;
$$;
revoke all on function app_private.create_device_token(text) from public, anon, authenticated;

-- Returns at most one row: the signed-in user (or device) for this request.
create or replace function app_private.current_app_user()
returns table (user_id uuid, display_name text, access_level text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.name, u.access_level
  from public.user_sessions s
  join public.users u on u.id = s.user_id
  where s.token = app_private.request_header('x-session-token')
    and s.expires_at > now()
    and u.access_level in ('user', 'manager', 'admin')
  union all
  select null::uuid, d.name, 'user'
  from app_private.device_tokens d
  where d.token_hash = encode(sha256(convert_to(app_private.request_header('x-device-token'), 'UTF8')), 'hex')
    and d.revoked_at is null
  limit 1
$$;

create or replace function app_private.require_signed_in()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from app_private.current_app_user()) then
    raise exception 'Sign in to Sunday Ops again to save changes.'
      using errcode = '42501', hint = 'Your session is missing or expired.';
  end if;
  return true;
end;
$$;

create or replace function app_private.require_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  level text;
begin
  select access_level into level from app_private.current_app_user();
  if level is null then
    raise exception 'Sign in to Sunday Ops again to save changes.'
      using errcode = '42501', hint = 'Your session is missing or expired.';
  end if;
  if level <> 'admin' then
    raise exception 'Only Sunday Ops admins can make this change.'
      using errcode = '42501';
  end if;
  return true;
end;
$$;

revoke all on function app_private.request_header(text) from public;
revoke all on function app_private.current_app_user() from public;
revoke all on function app_private.require_signed_in() from public;
revoke all on function app_private.require_admin() from public;
grant execute on function app_private.request_header(text) to anon, authenticated, service_role;
grant execute on function app_private.current_app_user() to anon, authenticated, service_role;
grant execute on function app_private.require_signed_in() to anon, authenticated, service_role;
grant execute on function app_private.require_admin() to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Change log
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists app_private.change_log (
  id          bigint generated always as identity primary key,
  changed_at  timestamptz not null default now(),
  table_name  text not null,
  operation   text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  row_id      text,
  user_id     uuid,
  actor       text not null,   -- user or device name, else the database role (service_role = scripts/edge functions)
  old_values  jsonb,           -- UPDATE: only the columns that changed; DELETE: whole row
  new_values  jsonb            -- UPDATE: only the columns that changed; INSERT: whole row
);
create index if not exists change_log_changed_at_idx on app_private.change_log (changed_at desc);
create index if not exists change_log_table_row_idx on app_private.change_log (table_name, row_id);
revoke all on app_private.change_log from public, anon, authenticated;
grant select on app_private.change_log to service_role;

create or replace function app_private.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_j   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_j   jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  old_d   jsonb;
  new_d   jsonb;
  who     record;
  rid     text;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, new_j -> o.key)
      into old_d, new_d
      from jsonb_each(old_j) o
     where (new_j -> o.key) is distinct from o.value
       and o.key not in ('updated_at', 'last_used_at');
    if old_d is null then
      return null;  -- nothing meaningful changed
    end if;
  else
    old_d := old_j;
    new_d := new_j;
  end if;

  select * into who from app_private.current_app_user();
  rid := coalesce(new_j, old_j) ->> 'id';
  if rid is null then
    -- composite-key tables: record the key-ish columns that are present
    rid := (
      select string_agg(k || '=' || (coalesce(new_j, old_j) ->> k), ',' order by k)
      from unnest(array['key', 'role_id', 'channel_id', 'row_id', 'column_id', 'location_id',
                        'target_row_id', 'target_column_id']) k
      where coalesce(new_j, old_j) ? k
    );
  end if;

  insert into app_private.change_log (table_name, operation, row_id, user_id, actor, old_values, new_values)
  values (tg_table_name, tg_op, rid, who.user_id, coalesce(who.display_name, current_user), old_d, new_d);
  return null;
end;
$$;
revoke all on function app_private.log_change() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- No TRUNCATE / REFERENCES / TRIGGER for browser roles, now or later
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t.relname);
  end loop;
end;
$$;

alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Gate writes table by table
-- ─────────────────────────────────────────────────────────────────────────────

-- write_rule / delete_rule: 'signed_in', 'admin', or null (no browser writes).
create or replace function pg_temp.gate_table(tbl text, write_rule text, delete_rule text, audit boolean)
returns void
language plpgsql
as $$
declare
  p record;
  write_check  text := case write_rule  when 'signed_in' then '(select app_private.require_signed_in())'
                                        when 'admin'     then '(select app_private.require_admin())' end;
  delete_check text := case delete_rule when 'signed_in' then '(select app_private.require_signed_in())'
                                        when 'admin'     then '(select app_private.require_admin())' end;
begin
  execute format('alter table public.%I enable row level security', tbl);

  for p in select policyname from pg_policies where schemaname = 'public' and tablename = tbl loop
    execute format('drop policy %I on public.%I', p.policyname, tbl);
  end loop;

  execute format('create policy "read" on public.%I for select to anon, authenticated using (true)', tbl);

  if write_check is null then
    execute format('revoke insert, update on public.%I from anon, authenticated', tbl);
  else
    execute format('create policy "%s insert" on public.%I for insert to anon, authenticated with check (%s)', write_rule, tbl, write_check);
    execute format('create policy "%s update" on public.%I for update to anon, authenticated using (%s) with check (%s)', write_rule, tbl, write_check, write_check);
  end if;

  if delete_check is null then
    execute format('revoke delete on public.%I from anon, authenticated', tbl);
  else
    execute format('create policy "%s delete" on public.%I for delete to anon, authenticated using (%s)', delete_rule, tbl, delete_check);
  end if;

  if audit then
    execute format('drop trigger if exists zz_log_change on public.%I', tbl);
    execute format('create trigger zz_log_change after insert or update or delete on public.%I
                    for each row execute function app_private.log_change()', tbl);
  end if;
end;
$$;

-- Event-day data: any signed-in crew member.
select pg_temp.gate_table('event_checklist_items',       'signed_in', 'signed_in', true);
select pg_temp.gate_table('event_checklist_completions', 'signed_in', 'signed_in', true);
select pg_temp.gate_table('checklist_completions',       'signed_in', 'signed_in', true);  -- legacy
select pg_temp.gate_table('runtime_values',              'signed_in', 'signed_in', true);
select pg_temp.gate_table('issues',                      'signed_in', 'admin',     true);
select pg_temp.gate_table('issue_photos',                'signed_in', 'admin',     true);
select pg_temp.gate_table('service_records',             'signed_in', 'admin',     true);
select pg_temp.gate_table('events',                      'signed_in', 'admin',     true);
select pg_temp.gate_table('sundays',                     'signed_in', 'admin',     true);

-- Configuration: admins only.
select pg_temp.gate_table('checklist_items',                'admin', 'admin', true);
select pg_temp.gate_table('event_templates',                'admin', 'admin', true);
select pg_temp.gate_table('event_template_items',           'admin', 'admin', true);
select pg_temp.gate_table('departments',                    'admin', 'admin', true);
select pg_temp.gate_table('locations',                      'admin', 'admin', true);
select pg_temp.gate_table('roles',                          'admin', 'admin', true);
select pg_temp.gate_table('schedule_item_types',            'admin', 'admin', true);
select pg_temp.gate_table('intercom_channels',              'admin', 'admin', true);
select pg_temp.gate_table('intercom_pack_types',            'admin', 'admin', true);
select pg_temp.gate_table('role_intercom_defaults',         'admin', 'admin', true);
select pg_temp.gate_table('role_intercom_default_channels', 'admin', 'admin', true);
select pg_temp.gate_table('input_list_sections',            'admin', 'admin', true);
select pg_temp.gate_table('input_list_columns',             'admin', 'admin', true);
select pg_temp.gate_table('input_list_rows',                'admin', 'admin', true);
select pg_temp.gate_table('input_list_room_values',         'admin', 'admin', true);
select pg_temp.gate_table('input_list_cell_links',          'admin', 'admin', true);
select pg_temp.gate_table('runtime_fields',                 'admin', 'admin', true);
select pg_temp.gate_table('weather_config',                 'admin', 'admin', true);
select pg_temp.gate_table('workbooks',                      'admin', 'admin', true);
select pg_temp.gate_table('workbook_schedule_items',        'admin', 'admin', true);
select pg_temp.gate_table('workbook_schedule_assignments',  'admin', 'admin', true);
select pg_temp.gate_table('workbook_pco_time_meta',         'admin', 'admin', true);

-- Written only by service-role scripts or edge functions: no browser writes.
select pg_temp.gate_table('attendance',          null, null, false);
select pg_temp.gate_table('loudness',            null, null, false);
select pg_temp.gate_table('weather',             null, null, false);
select pg_temp.gate_table('stream_analytics',    null, null, false);
select pg_temp.gate_table('service_runtimes',    null, null, false);
select pg_temp.gate_table('propresenter_config', null, null, false);
select pg_temp.gate_table('special_events',      null, null, false);
select pg_temp.gate_table('resi_events',         null, null, false);
select pg_temp.gate_table('import_runs',         null, null, false);

-- Issue reporter: migration 070 added issues.reported_by / reporter_name and the
-- app sends both, but browser roles only had column-level INSERT on the older
-- issue columns, so logging an issue has failed with "permission denied" since
-- Dec 13. Allow the two columns, and fill them from the verified session so a
-- caller can't log an issue under someone else's name.
grant insert (reported_by, reporter_name) on public.issues to anon, authenticated;

create or replace function app_private.set_issue_reporter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who record;
begin
  select * into who from app_private.current_app_user();
  if found and who.user_id is not null then
    new.reported_by := who.user_id;
    new.reporter_name := who.display_name;
  end if;
  return new;
end;
$$;
revoke all on function app_private.set_issue_reporter() from public, anon, authenticated;

drop trigger if exists set_issue_reporter on public.issues;
create trigger set_issue_reporter before insert on public.issues
  for each row execute function app_private.set_issue_reporter();

-- Evaluations were removed from the app (Dec 2026); the responses stay private.
alter table public.evaluations enable row level security;
drop policy if exists "Anyone can read evaluations" on public.evaluations;
drop policy if exists "Anyone can submit evaluations" on public.evaluations;
revoke all on public.evaluations from anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- TEMPORARY relay allowance (applied with 072 on 2026-12-19)
-- ─────────────────────────────────────────────────────────────────────────────
--
-- 072 requires a signed-in user or a device token for runtime_values and
-- sundays. On 2026-12-19 the relay Mac was still using the anon key with no
-- device token (its daily 5:00 AM check-in came from the church network),
-- and nobody could reach that Mac before Sunday's services. This reopens
-- exactly what the relay does: insert/update runtime_values and insert
-- sundays. Deletes stay gated. Writes are still recorded in
-- app_private.change_log (actor "anon" when no session is sent).
--
-- 072's policies can't simply be OR'd with a permissive one, because they
-- raise an error when there is no session, so they are replaced here.
--
-- Undo as soon as the change log shows the relay saving as "ProPresenter relay"
-- (not "anon"): drop the three "relay allowance" policies and recreate the
-- "signed_in insert" / "signed_in update" policies from gate_table above.

drop policy "signed_in insert" on public.runtime_values;
drop policy "signed_in update" on public.runtime_values;
create policy "relay allowance insert" on public.runtime_values
  for insert to anon, authenticated with check (true);
create policy "relay allowance update" on public.runtime_values
  for update to anon, authenticated using (true) with check (true);

drop policy "signed_in insert" on public.sundays;
create policy "relay allowance insert" on public.sundays
  for insert to anon, authenticated with check (true);
