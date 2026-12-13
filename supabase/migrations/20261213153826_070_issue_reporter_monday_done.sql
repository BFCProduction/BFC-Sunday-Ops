-- 070: issue reporter + Monday.com "Done" sync.
--
-- reported_by / reporter_name: who logged the issue. The app fills both on
-- insert; push-monday-issue fills them from the verified session when they
-- are missing and posts "Logged by" on the Monday item's update.
--
-- monday_done_at: when sync-monday-status last saw the linked Monday item
-- with Status = Done. The sync sets resolved_at only when this goes from
-- null to a time, so an issue someone reopens in Sunday Ops is not
-- re-resolved while the Monday item stays Done. It is cleared if the Monday
-- item moves off Done.
--
-- The 15-minute schedule (pg_net + pg_cron) is set up separately because
-- it needs the cron secret from Vault; see README "Monday.com".

alter table public.issues
  add column if not exists reported_by uuid references public.users(id) on delete set null,
  add column if not exists reporter_name text,
  add column if not exists monday_done_at timestamptz;
