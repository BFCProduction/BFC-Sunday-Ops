-- 077: Run of Service — Planning Center item-note categories per service type.
--
-- Refreshed from PCO (/service_types/{id}/item_note_categories) on every
-- Run of Service sync. A role column whose name matches one of these
-- categories (case-insensitive) is linked to it automatically, so "Graphics"
-- in Sunday Ops is the PCO Graphics notes without any setup. An explicit
-- ros_columns.pco_note_category still wins.
--
-- Service-role only, like the other ros_* tables.

create table if not exists public.ros_note_categories (
  pco_service_type_id text not null,
  pco_category_id     text not null,
  name                text not null,
  synced_at           timestamptz not null default now(),
  primary key (pco_service_type_id, pco_category_id)
);

alter table public.ros_note_categories enable row level security;
revoke all on public.ros_note_categories from public, anon, authenticated;
grant all on public.ros_note_categories to service_role;
