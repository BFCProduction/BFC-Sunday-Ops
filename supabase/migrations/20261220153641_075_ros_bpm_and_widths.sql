-- 075: Run of Service — BPM from Planning Center, and personal column widths.
--
-- ros_items.bpm
--   The song arrangement's BPM as set in PCO (Arrangement.bpm), copied on
--   each sync like key_name. Null for non-songs and songs with no BPM set.
--
-- ros_user_prefs.widths
--   Each person's column widths in pixels, keyed by the same column keys as
--   column_order ("title", "pco:start", a role column's id, "note:<cat>").
--   Columns with no entry use the default width.
--
-- Both tables stay service-role only (run-of-show edge function).

alter table public.ros_items      add column if not exists bpm numeric;
alter table public.ros_user_prefs add column if not exists widths jsonb not null default '{}'::jsonb;
