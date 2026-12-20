-- 076: Run of Service — role columns that ARE a Planning Center note category.
--
-- ros_columns.pco_note_category
--   When set (e.g. "Graphics"), the column shows that PCO item-note category
--   instead of Sunday Ops cells, and edits are saved to the item's note in
--   PCO. Edits made in PCO come back on the next sync. The separate read-only
--   "PCO: Graphics" column is no longer shown. One live column per category.
--
-- ros_items.pco_note_ids
--   { category: [PCO ItemNote ids] } from the last sync, so an edit can update
--   (or delete) the right note.
--
-- ros_items.pco_service_type_id
--   The PCO service type the plan was found under on the last sync (the
--   event's own type, or a fallback), needed to address the item in PCO.

alter table public.ros_columns add column if not exists pco_note_category text
  check (pco_note_category is null or length(trim(pco_note_category)) between 1 and 80);
create unique index if not exists ros_columns_pco_note_category_live
  on public.ros_columns (lower(pco_note_category))
  where pco_note_category is not null and archived_at is null;

alter table public.ros_items add column if not exists pco_note_ids jsonb not null default '{}'::jsonb;
alter table public.ros_items add column if not exists pco_service_type_id text;
