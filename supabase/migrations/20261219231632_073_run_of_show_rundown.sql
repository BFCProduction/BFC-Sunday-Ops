-- Run of Show rundown: a saved copy of each event's PCO plan items plus
-- crew-owned role columns (A1, Video, Lighting...) with one cell per item.
--
-- Planning Center stays the owner of the service order: ros_items is
-- refreshed from PCO each time someone opens the rundown and is never
-- edited in Sunday Ops. Crew notes live in ros_cells, keyed by the PCO item
-- id (not its position), so they follow an item when PCO reorders or renames
-- it. An item deleted in PCO gets removed_at set and its cells are kept
-- (hidden); if the item comes back (same PCO id, or a new item with the same
-- title in the same plan) its notes come back with it.
--
-- Each sync compares the new plan with the saved copy and records what
-- changed on the item (pco_change / pco_changed_at: added, moved, renamed,
-- length, description or PCO notes edited). ros_event_views remembers when
-- each person last opened an event's rundown, so the page flags what changed
-- since they last looked.
--
-- Who may type in a role column: anyone scheduled on that event's PCO plan
-- in one of the column's pco_positions (ros_event_team is the saved copy of
-- the plan's team), plus admins. Everyone signed in can read every column.
--
-- Access: RLS on, nothing granted to anon/authenticated. The browser goes
-- through the run-of-show edge function, which checks the Sunday Ops
-- session and uses the service role.

create table if not exists public.ros_columns (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(trim(name)) between 1 and 40),
  sort_order    integer not null default 0,
  pco_positions text[] not null default '{}',
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.ros_items (
  event_id           uuid not null references public.events(id) on delete cascade,
  pco_item_id        text not null,
  sequence           integer not null default 0,
  title              text not null default '',
  item_type          text not null default 'item',
  length_seconds     integer,
  description        text,
  service_position   text,
  key_name           text,
  computed_starts_at timestamptz,
  pco_notes          jsonb not null default '{}'::jsonb,  -- { "<category>": "<note>" }
  removed_at         timestamptz,
  pco_change         text,         -- last change seen in PCO, e.g. "Moved", "Length 3:00 → 4:30"
  pco_changed_at     timestamptz,
  synced_at          timestamptz not null default now(),
  primary key (event_id, pco_item_id)
);

create table if not exists public.ros_cells (
  event_id    uuid not null,
  pco_item_id text not null,
  column_id   uuid not null references public.ros_columns(id) on delete cascade,
  value       text not null default '' check (length(value) <= 2000),
  updated_by  uuid references public.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (event_id, pco_item_id, column_id),
  foreign key (event_id, pco_item_id)
    references public.ros_items(event_id, pco_item_id) on delete cascade
);

create index if not exists ros_cells_event_updated_idx
  on public.ros_cells (event_id, updated_at);

create table if not exists public.ros_event_team (
  event_id      uuid not null references public.events(id) on delete cascade,
  pco_person_id text not null,
  position_name text not null,
  synced_at     timestamptz not null default now(),
  primary key (event_id, pco_person_id, position_name)
);

create table if not exists public.ros_event_views (
  user_id  uuid not null references public.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  seen_at  timestamptz not null default now(),
  primary key (user_id, event_id)
);

-- Each person's own column order and hidden columns. Keys are column ids or
-- fixed keys for the PCO columns ("pco:length", "note:<category>").
create table if not exists public.ros_user_prefs (
  user_id      uuid primary key references public.users(id) on delete cascade,
  column_order text[] not null default '{}',
  hidden       text[] not null default '{}',
  updated_at   timestamptz not null default now()
);

alter table public.ros_columns    enable row level security;
alter table public.ros_items      enable row level security;
alter table public.ros_cells      enable row level security;
alter table public.ros_event_team enable row level security;
alter table public.ros_user_prefs enable row level security;
alter table public.ros_event_views enable row level security;

revoke all on public.ros_columns    from public, anon, authenticated;
revoke all on public.ros_items      from public, anon, authenticated;
revoke all on public.ros_cells      from public, anon, authenticated;
revoke all on public.ros_event_team from public, anon, authenticated;
revoke all on public.ros_user_prefs from public, anon, authenticated;
revoke all on public.ros_event_views from public, anon, authenticated;

grant all on public.ros_columns    to service_role;
grant all on public.ros_items      to service_role;
grant all on public.ros_cells      to service_role;
grant all on public.ros_event_team to service_role;
grant all on public.ros_user_prefs to service_role;
grant all on public.ros_event_views to service_role;

-- Starting role columns, matched to the PCO positions the crew is scheduled
-- in today. Admins can rename them and change positions in Settings.
insert into public.ros_columns (name, sort_order, pco_positions)
select v.name, v.sort_order, v.pco_positions
from (values
  ('Producer', 0, array['Producer', 'Production Director']),
  ('A1',       1, array['Audio: A1', 'Audio: A2']),
  ('Video',    2, array['Video: Technical Director', 'Video: Switcher', 'Video: Engineer']),
  ('Cameras',  3, array['Video: Camera PTZ', 'Video: Camera 2', 'Video: Camera 5', 'Video: Camera 6', 'Video: Camera 7']),
  ('Graphics', 4, array['Video: Graphics']),
  ('Lighting', 5, array['Lighting: Designer', 'Lighting: Operator']),
  ('Stage',    6, array['Stage Manager'])
) as v(name, sort_order, pco_positions)
where not exists (select 1 from public.ros_columns);
