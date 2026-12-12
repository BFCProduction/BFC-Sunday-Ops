-- Reconstructed 2026-12-12 from production supabase_migrations.schema_migrations.
-- Applied directly to production on 2026-08-15/16, outside this repo. These
-- objects belong to a separate "BFC Production Dashboard" client; no code in
-- this repo references them. Kept here so the repo matches production.

-- BFC Production Dashboard — foundation (additive; own tables only)

-- 1) Staff gate
create table if not exists dashboard_staff (
  pco_id      text primary key,
  name        text,
  added_by    text,
  created_at  timestamptz not null default now()
);
alter table dashboard_staff enable row level security;
create policy "read staff list" on dashboard_staff for select using (true);

-- 2) Personal calendar opt-in
create table if not exists dashboard_calendar_links (
  id           uuid primary key default gen_random_uuid(),
  pco_id       text not null,
  person_name  text not null,
  ical_url     text not null,
  color        text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
alter table dashboard_calendar_links enable row level security;
create policy "read calendar links" on dashboard_calendar_links for select using (true);

-- 3) PCO time classifier overrides
create table if not exists dashboard_pco_time_rules (
  name_pattern text primary key,
  disposition  text not null check (disposition in ('keep','skip')),
  updated_by   text,
  updated_at   timestamptz not null default now()
);
alter table dashboard_pco_time_rules enable row level security;
create policy "read time rules" on dashboard_pco_time_rules for select using (true);

-- 4) Community clipboard
create table if not exists clipboard_items (
  id                    uuid primary key default gen_random_uuid(),
  kind                  text not null check (kind in ('file','text','link')),
  label                 text not null,
  body                  text,
  file_url              text,
  file_name             text,
  posted_by_name        text not null,
  posted_by_avatar_url  text,
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null
);
create index if not exists clipboard_items_expires_idx on clipboard_items (expires_at);
alter table clipboard_items enable row level security;
create policy "read clipboard"   on clipboard_items for select using (true);
create policy "insert clipboard" on clipboard_items for insert with check (true);
create policy "delete clipboard" on clipboard_items for delete using (true);
