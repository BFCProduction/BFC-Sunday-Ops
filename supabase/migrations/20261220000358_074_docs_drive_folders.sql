-- 074: Docs tab — each event type links to its own Drive folder, and any
-- event can point at a folder of its own.
--
-- service_types.docs_drive_folder_id
--   The Drive folder (by ID, so renaming a folder never breaks the link) that
--   scripts/sync-production-docs.js reads for that event type's upcoming
--   events. Several types can share one folder: Sunday 9:00 and 11:00 both
--   read "01 Sunday Mornings", and a ".1" / ".2" filename suffix picks the
--   first or second service of the day.
--
-- events.docs_drive_folder_id
--   Optional per-event override (special events whose docs live in their own
--   "05 Events" folder). When set, every supported file in that folder goes to
--   the event and the event-type folder is ignored for it.
--
-- Both are set from the app through the module-admin edge function (event
-- type: Admin; event: Manager), so the browser gets read access only.

alter table public.service_types add column if not exists docs_drive_folder_id text;
alter table public.events        add column if not exists docs_drive_folder_id text;

comment on column public.service_types.docs_drive_folder_id is
  'Google Drive folder ID the docs sync reads for this event type (Docs tab).';
comment on column public.events.docs_drive_folder_id is
  'Optional Google Drive folder ID that replaces the event type folder for this event (Docs tab).';

grant select (docs_drive_folder_id) on public.service_types to anon, authenticated;
grant select (docs_drive_folder_id) on public.events        to anon, authenticated;

-- Folders under "00 Prod Doc This Week" (checked 2026-12-19; all are
-- anyone-with-link Viewer, which is how the service account reads them).
update public.service_types set docs_drive_folder_id = '1a0JbvaH6iBtqfKkelQLdwPjcdXt77ByO'  -- 01 Sunday Mornings
 where slug in ('sunday-9am', 'sunday-11am') and docs_drive_folder_id is null;
update public.service_types set docs_drive_folder_id = '1g4vZF0WVMFHx5F6_YCBG71bIE1jJjnii'  -- 03 Celebrate Recovery
 where slug = 'celebrate-recovery' and docs_drive_folder_id is null;
update public.service_types set docs_drive_folder_id = '1vlvbf1pb0QiroyBKMzN9HE7Il-tqY_Ha'  -- 04 BFC Students
 where slug = 'bfc-students' and docs_drive_folder_id is null;
update public.service_types set docs_drive_folder_id = '1Bdjl_5V4F1GU0v16CEr6rV5n4CzcdMNe'  -- 05 BFC College
 where slug = 'bfc-college' and docs_drive_folder_id is null;
