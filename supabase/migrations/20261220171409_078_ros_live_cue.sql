-- 078: Run of Service — the live item, advanced by hand.
--
-- Replaces the clock estimate from PCO planned times. One row per event:
-- the PCO item that is live now and when it went live, so every device shows
-- the same countdown. Set through the run-of-show edge function (Start / Next
-- / Back / End); a null current item means the service isn't running.
--
-- Service-role only, like the other ros_* tables.

create table if not exists public.ros_event_live (
  event_id        uuid primary key references public.events(id) on delete cascade,
  current_item_id text,
  started_at      timestamptz,
  updated_by      uuid references public.users(id) on delete set null,
  updated_at      timestamptz not null default now()
);

alter table public.ros_event_live enable row level security;
revoke all on public.ros_event_live from public, anon, authenticated;
grant all on public.ros_event_live to service_role;
