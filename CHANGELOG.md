# Changelog

## 2026-12-25 — Attendance sheet: weather is saved, not re-downloaded

- **Cause:** the sheet's Weather tab re-downloaded every hour since 2020 with eight live `IMPORTDATA` formulas. Whenever Google failed to fetch one, Temp and Conditions went blank (four times in the week of Dec 20).
- **Fix:** the Weather tab now holds plain values, and `sync-attendance-sheet.js` appends each new hour from Open-Meteo on the Monday and Thursday runs (`scripts/lib/sheet-weather.js`). It covers any service, midweek ones included. A weather outage doesn't hold up attendance numbers; the run fails so GitHub emails it, and the next run fills the gap.
- **Fix:** weather for services during daylight saving time was read one hour late (a 9:00 AM July service showed 10:00 AM weather), because Open-Meteo uses one UTC offset for a whole response. Saved hours were corrected in the sheet and the sync converts each hour itself. Those past temperatures dropped about 3 °F on average (7 °F at most); winter services did not change.
- Test: `tests/sheetWeather.test.ts`.

## 2026-12-24 — Fix: switching events could save a record under the wrong date and service

- **Cause:** Attendance and Loudness kept the screen's date and service inside the autosave's change check. Switching events changed those before the new event loaded, so the form counted as edited and saved the *old* event's record with the *new* event's date and service. An empty form did it too. On Dec 23 this left a blank record for the Dec 27 9:00 event labeled Dec 20 11:00 (corrected in production by hand). A runtime still unsaved at the moment of a switch could be mislabeled the same way.
- **Fix:** switching events with nothing typed no longer saves anything, which also stops an untouched form from writing back old values over someone else's newer ones. All three tabs now save through `src/lib/serviceRecords.ts`, which reads the date and service from the event itself, and corrects them on an existing record.
- Checked production: no other event-linked record has a date or service that differs from its event.
- Test: `tests/serviceRecordLabels.test.ts`.

## 2026-12-24 — Attendance sheet sync: stops writing weather, skips duplicate records

- **Fix:** the Dec 24 sync failed and wrote nothing. The Dec 21 change filled Temp and Conditions for Dec 20 as typed values, but those columns are one formula each, so the typed cells turned both headers into `#REF!`, blanked weather for every row, and tripped the sync's header check. The sync no longer writes or checks M and N; the sheet's formula fills them.
- **Fix:** when Sunday Ops has two records for the same date and service, only the one with the most numbers is synced (a warning is logged for the other). A blank `regular_11am` record dated Dec 20, attached to the Dec 27 9:00 event, could otherwise have wiped the real Dec 20 11:00 numbers in the Sunday Ops tab.
- **In the sheet (by hand):** cleared the four typed weather cells, re-requested the Weather tab's Open-Meteo imports (all were stuck on "Could not fetch url"), and taught the Attendance key formula (AH8) a Christmas Eve key, `yyyy-mm-dd|hhmm`, so those rows can show message time and loudness.
- Test: `tests/attendanceSheetSync.test.ts`.

## 2026-12-21 — Attendance sheet sync: schedule moved off the top of the hour, Monday backup run

- **Fix:** the Monday Dec 21 sync never started (GitHub drops many `:00` scheduled runs; the Dec 17 Thursday run was 4h45m late), so Dec 20 wasn't in the Stream Analytics Master sheet. Ran it by hand (YouTube views 495 / 155, Attendance rows 730-731 added).
- `attendance-sheet-sync.yml` now runs Monday and Thursday at 13:23 UTC (7:23 AM CST) and adds a backup Monday run at 14:23 UTC (8:23 AM CST) that also reads YouTube views.
- **New:** the sync also fills blank **Temp (°F)** and **Conditions** (Attendance M, N) from the app's Sunday weather import, rounded to whole degrees. These used to come from the sheet's Submit row, which the sync bypasses, so Dec 20 had none. Repeats are harmless: the sync only fills blank cells, so the first run that lands sets the sheet's YouTube views.

## 2026-12-20 — Run of Service timer is run by hand

- **No more guessing from the clock.** The live row and countdown no longer follow PCO's planned times. Admins and anyone scheduled on the event's plan get **Start service**, then **Back / Next: <item> / End**, plus a play button on every item to jump to it (skipped or repeated items). Everyone else sees the same live row and countdown.
- The countdown starts when the item is cued and runs from its PCO length; past zero it turns red and counts up (`+0:12`). Items with no length count up. Same look as before.
- New table **`ros_event_live`** (migration `078`, service-role only); `run-of-show` adds a `set_live` action and returns `live` (with the server's time, so every screen's countdown matches) and `can_cue` on `load` and `cells`. The page polls every 3 seconds while a service is running (20 otherwise).
- Tests: `tests/rosNow.test.ts` rewritten for cues; `canCue` in `run-of-show/logic_test.ts`.

## 2026-12-20 — Migration 077 file renamed to its production version

- Renamed `20261220163500_077_ros_note_categories.sql` to `20261220164036_077_ros_note_categories.sql` to match the version recorded in production. No schema change.

## 2026-12-20 — PCO note columns link up on their own and can be edited

- **No setup needed.** A Run of Service role column whose name matches a Planning Center note category (e.g. Graphics) now *is* that PCO note column automatically, so the separate "PCO: Graphics" column goes away and edits save to PCO. The Settings field still overrides (for a column named differently from its PCO category).
- **PCO note columns with no matching column** (e.g. "PCO: Lyrics") can be edited by admins; edits save to Planning Center the same way (editor's own PCO login, conflict check first). Everyone else still sees them read-only.
- The sync now reads the service type's note categories from PCO (`item_note_categories`) and keeps them in **`ros_note_categories`** (migration `077`), so a column links even on a plan where that category has no notes yet.
- `run-of-show`: `load` returns each column's effective `pco_note_category` and `can_edit_pco_notes`; new `save_note` action (admins, or someone who can edit a column linked to that category); `columns` suggests synced categories.
- Test: `effectiveNoteCategory` in `run-of-show/logic_test.ts`.

## 2026-12-20 — Run of Service: role columns can be a PCO note category, edited both ways

- **Link a column to a PCO note category** (Settings → Run of Service → "Linked Planning Center note category", suggestions from categories seen on recent plans). Graphics is the first use: the Graphics column now shows each item's PCO Graphics note, and the separate read-only "PCO: Graphics" column goes away. One live column per category.
- **Edits save to Planning Center** with the editor's own PCO login (Alan's choice), so PCO shows who changed it and PCO's permissions apply: someone without edit access to the plan gets "Planning Center didn't let your account edit this plan" and nothing changes. Who may type in the column in Sunday Ops is unchanged (scheduled positions + admins). Empty text deletes the note; a missing note is created in that category.
- **PCO edits come back** on the regular re-check (open, every 2 minutes, returning to the page). Our own edits update the saved copy, so they aren't flagged as PCO changes.
- **Both sides at once:** before writing, the function reads the note from PCO and compares it with the text the person started from. If PCO changed in between, nothing is written, the person's text stays in the box with a message, and the page pulls PCO's version (Esc shows it; saving again replaces it on purpose). Items with more than one note in the category must be edited in PCO.
- `run-of-show`: `save_cell` takes `expected` for linked columns; `save_column` takes `pco_note_category` (only changed when sent; duplicates refused); `columns` returns `known_note_categories`. Sync stores PCO note ids and the service type the plan was found under.
- **Migration `20261220161702_076_ros_pco_note_columns.sql`** (applied to production 2026-12-20, file renamed to match): `ros_columns.pco_note_category` (+ unique per live category), `ros_items.pco_note_ids jsonb`, `ros_items.pco_service_type_id`. `run-of-show` v3 deployed the same morning (includes the pre-service start-time fix).
- Tests: `run-of-show/logic_test.ts` (note ids by category, conflict compare, category cleaning), `tests/runOfShow.test.ts` (linked column replaces the PCO column). Writing to PCO itself is untested here (Planning Center isn't reachable from the build machine); first real test is a live plan.
## 2026-12-20 — Run of Service: pre-service items get their real start times

- **Fix:** pre-service items (e.g. Prayer Time / Prelude) showed as starting at the service time. PCO's `Item.service_position` is `pre` / `during` / `post`, but `computeStartTimes` in `run-of-show/logic.ts` looked for `pre_service` / `post_service`, which PCO never sends, so every item was timed forward from the service start. New `servicePhase()` accepts both spellings; pre-service items now count back from the service start, as in PCO. Times correct themselves the next time someone opens the plan (no migration). The live now-row uses the same times.
- Test added in `run-of-show/logic_test.ts` with PCO's real values. The retired `pco-plan-items` function has the same old check; it's no longer used by the app and is left as is.

## 2026-12-20 — Run of Service: drag, resize and hide columns; BPM

- **Drag a header to reorder** (computer grid, `@dnd-kit` sortable on the header row). The new order is saved in the person's full column order, hidden columns included, so they come back in place. The Item column stays first.
- **Drag a header's right edge to resize**, like Google Sheets; double-click the edge to reset. The grid uses fixed table layout and sizes to the columns. Widths are per person in the new `ros_user_prefs.widths` (column key → px, clamped 48–1200); the Item column's key is `title`.
- **Eye on hover hides a column.** The Columns button stays for bringing hidden columns back and for phones.
- **BPM column** (`pco:bpm`): the song arrangement's BPM from Planning Center. The sync now asks PCO for `include=item_notes,arrangement` and saves it to `ros_items.bpm` (songs only). Phone cards show it beside the key. People who already saved a column order get BPM at the end; drag it where you want it.
- `save_prefs` accepts an optional `widths` and returns the saved row; an older page that doesn't send widths keeps the saved ones.
- **Migration `20261220153641_075_ros_bpm_and_widths.sql`** (applied to production 2026-12-20): `ros_items.bpm numeric`, `ros_user_prefs.widths jsonb default '{}'`. Edge function `run-of-show` v2 deployed the same morning. The page also works against the old function (no BPM, widths kept only on the device until reload).
- Tests: `tests/runOfShow.test.ts` (moveColumn, columnWidth, formatBpm), `supabase/functions/run-of-show/logic_test.ts` (cleanWidths, cleanBpm).

## 2026-12-20 — Event opens to the Run of Service; Schedule tab; readiness on Checklist

- **Event Overview is now just the Run of Service.** `Dashboard.tsx` renders the full rundown (`RunOfShow`), with a red banner above it only when High/Critical issues are open. The `#/overview/<id>` URL is unchanged, so old links still work.
- **Schedule tab** (`src/screens/Schedule.tsx`, route `#/schedule/<id>`): the PCO plan times that used to sit beside the rundown, full width, with the standard Sunday times when PCO has none. Only one item is marked NOW at a time (the latest one that has started); before, two overlapping items could both show NOW.
- **Department readiness moved to the Checklist** page: overall and per-department progress for every item, above the sections. Tapping a department filters the list to it; tap again for All. Hidden in edit mode.
- **Six tabs.** Desktop sidebar: Run of Service, Schedule, Docs, Checklist, Issue Log, Event Data. Phone bar: Service, Schedule, Docs, Checklist, Issues, Data (checked at 360 px wide).

## 2026-12-20 — Modules becomes Docs, with a Drive folder per event type

- **Docs tab** (was Modules). It opens straight to the event's documents (`src/screens/EventDocs.tsx`, replacing `EventModules.tsx`) and starts on the first kind of document the event has. A banner says where the files come from (linked Drive folder) or, once the event's date has passed, that they're kept as they were that week. Managers can point one event at its own Drive folder or add a file by hand. Crew, Supplies, Intercom and Input List are added from Workbooks now; events that already have one show it under "Other modules on this event".
- **A Drive folder per event type, by ID** (migration `20261220000358_074_docs_drive_folders.sql`, applied to production 2026-12-19: `service_types.docs_drive_folder_id`, `events.docs_drive_folder_id`, read-only to the browser). Seeded: Sunday 9:00 and 11:00 → `01 Sunday Mornings`, Celebrate Recovery → `03`, BFC Students → `04`, BFC College → `05`. Admins change them in the new **Settings → Docs**; `module-admin` gains `set_service_type_docs_folder` (Admin) and `set_event_docs_folder` (Manager), which take a pasted folder link (`_shared/drive-folder.ts`).
- **Sync rewritten** (`scripts/sync-production-docs.js`, rules in `scripts/lib/docs-matching.js`):
  - reads every linked folder, plus each event's own folder, instead of finding "01 Sunday Mornings" by name;
  - `.1` / `.2` pick the first or second service of the day by start time, and files with no number go to every service that day, so single-service ministries work with plain dates;
  - any undated "… - IO" sheet is a standing input list for the next event date (no longer only "Sunday Mornings - IO");
  - follows shortcuts to whole folders (the special-event habit) and gives undated files the date of a dated folder above them;
  - re-copies a file when Drive has a newer version (before, only the IO was re-checked, so a replaced stage plot kept the old copy);
  - drops files removed from Drive from events after today, but never from today's event;
  - never touches past events, so each event's copy is frozen as that week's record;
  - skips set designs, video, audio and files over 50 MB.
- Workflow `docs-sync.yml` gets a `dry_run` input. Uploads use a 60-second cache and the viewer adds a version stamp, so a refreshed file shows up on phones.
- **Phone bottom bar: five tabs** (Run of Service, Docs, Check, Issues, Data). Home is the BFC Production logo, which already went Home. Labels can wrap to two lines.
- Tests: `tests/docsMatching.test.ts`, `supabase/functions/_shared/drive-folder_test.ts`.

## 2026-12-19 — Run of Service lives on Event Overview

- **Renamed "Run of Show" to "Run of Service"** everywhere people see it: Overview, Settings → Run of Service, What's New and the server's messages. Code, table and function names (`RunOfShow.tsx`, `ros_*`, `run-of-show`) keep their old names.
- **Event Overview now shows the new rundown** (role columns, your own column order, PCO change tags) in place of the old read-only PCO card. The separate page's Rundown button and sidebar item are gone; `#/run-of-show/<id>` links still open it full-page.
- **Live "now" row moved over.** During the service the current item is highlighted with a countdown and progress bar, finished items dim, and a Live badge shows in the header, estimated from PCO planned times as before (`src/lib/rosNow.ts`).
- Overview no longer calls `pco-plan-items`; the schedule still uses `pco-plan-times`.

## 2026-12-19 — ProPresenter relay retired; crew enter runtimes by hand

- **Why.** The relay's saves had been failing since migration 016: it upserted runtimes on `(sunday_id, field_id)`, but runtimes became per-event rows and that unique index is partial, so every write errored ("no unique or exclusion constraint matching the ON CONFLICT specification"). The runtimes in Sunday Ops have been coming from crew typing them in, and that is now the permanent process.
- **Removed:** `scripts/propresenter-relay.js`, `scripts/run-propresenter-relay.sh`, `scripts/install-relay-launch-agent.sh`, `docs/relay-mac-setup.md`, and their README/inventory entries. The README now has a short "Runtimes" section with the two commands to remove the LaunchAgent from CGC.
- **App:** the Runtimes screen no longer shows ProPresenter host/clock/pull details or the "values auto-populate" note; the runtime field editor is down to label, service and analytics key. Manual entry and autosave are unchanged.
- **Migration 073 (applied, production version `20261219232405`):** closes the temporary relay allowance from 072, so `runtime_values` and `sundays` writes need a sign-in again, and revokes the "ProPresenter relay" device token. The unused relay columns on `runtime_fields` stay in place.

## 2026-12-19 — Run of Show becomes a rundown with role columns

- **New Run of Show page** (`#/run-of-show/<event-id>`, sidebar "Run of Show", "Rundown" button on the Overview card). Planning Center still owns the order: each time the page opens, and every 2 minutes while it stays open, the `run-of-show` edge function copies the linked plan's items, plan times, item notes and scheduled team into `ros_items` / `ros_event_team`. Items are never edited in Sunday Ops.
- **Role columns** (`ros_columns`): Producer, A1, Video, Cameras, Graphics, Lighting, Stage to start, each mapped to the PCO positions crew are scheduled in today (for example "Audio: A1"). People scheduled on that event's plan in a column's positions can type in it; admins can edit any column. Everyone sees every column. Admins rename, add, reorder, hide and map columns in Settings → Run of Show.
- **One cell per item per role column** (`ros_cells`), keyed by the PCO item id, so a note follows its item when PCO reorders or renames it. Other people's notes show up within 20 seconds.
- **Personal view**: each person reorders and hides columns for themselves (Columns button), saved to their account (`ros_user_prefs`), so it follows them between devices. Computer: wide grid with the item column fixed while the rest scroll sideways. Phone: one card per item with the person's visible columns.
- **PCO item notes** (per-team note categories) show as read-only "PCO: <category>" columns on weeks they are used.
- **Changed since you last looked.** Each sync compares the plan with the saved copy and tags items Added, Moved (by relative order, so one insert doesn't flag everything below it), Renamed, Length changed, Description edited or PCO notes edited. `ros_event_views` remembers when each person last opened the event, so the page tags and counts only what changed since then, and lists items removed from PCO.
- **Deleted items keep their notes.** An item deleted in PCO is hidden with its notes kept; if it comes back with the same PCO id, or as a new item with the same title in the same plan, its notes come back too.
- **Security.** All six new tables have RLS on and no grants to `anon` / `authenticated`; the browser only reaches them through `run-of-show`, which checks the Sunday Ops session. Migration `20261219231632_073_run_of_show_rundown.sql`.
- Tests: `supabase/functions/run-of-show/logic_test.ts` (position matching, start times, change detection, note restore), `tests/runOfShow.test.ts` (column order, change flags).

## 2026-12-19 — Lockdown applied to production; temporary relay allowance

- **Migration 072 is live** (production version `20261219230813`; repo file renamed to match). Checked right after: a write with no session or a fake token gets "Sign in to Sunday Ops again to save changes.", reads still work, 31 tables carry the change-log trigger, and no browser role can TRUNCATE a table.
- **Temporary relay allowance.** The ProPresenter relay Mac still used the anon key with no device token (its 5:00 AM check-in came from the church network), and it couldn't be reached before Sunday. So the same migration keeps `runtime_values` insert/update and `sundays` insert open without a sign-in. Deletes stay gated, and those writes still land in the change log (actor `anon`). Once the relay saves as "ProPresenter relay", drop the three "relay allowance" policies and restore the `signed_in` ones (see the end of the migration file).
- A device token named "ProPresenter relay" has been created; the relay Mac needs `git pull` plus `SUNDAY_OPS_DEVICE_TOKEN` in `.env.local` (README, "ProPresenter Relay").

## 2026-12-19 — Database writes need a Sunday Ops sign-in; every change is logged

- **The gap.** The browser talks to Supabase with the public anon key, and the database never checked the Planning Center sign-in. Anyone holding that key (it ships in the built app) could insert, update, delete or TRUNCATE most tables, including `service_records`, checklists, issues, workbooks and all Settings tables, and nothing recorded who changed what.
- **Sign-in sent with every save.** `src/lib/sessionFetch.ts` wraps the Supabase client's fetch so every `/rest/v1/` request carries the user's session token as `x-session-token`. Storage and edge-function calls are left alone.
- **Database checks it (migration 072).** `app_private.current_app_user()` looks the token up in `user_sessions` (must be unexpired). Row level security on 31 tables now requires a signed-in user for event-day data (checklists, runtimes, issues, service records, events) and Admin for configuration (Settings, templates, input lists, intercom, workbooks, runtime fields, weather config). Deleting issues, issue photos and sundays needs Admin. A save without a valid session fails with "Sign in to Sunday Ops again to save changes." instead of silently doing nothing. Reads are unchanged.
- **Script-only tables closed.** `attendance`, `loudness`, `weather`, `stream_analytics`, `service_runtimes`, `propresenter_config`, `special_events`, `resi_events` and `import_runs` lose browser writes (service-role scripts are unaffected). `evaluations` is no longer readable or writable by the browser (Eval was removed from the app).
- **No TRUNCATE.** TRUNCATE, REFERENCES and TRIGGER are revoked from `anon`/`authenticated` on every public table, and from tables created later (default privileges).
- **Change log.** `app_private.change_log` records every insert, update and delete on the gated tables: when, table, row id, the user (or device, or `service_role` for scripts), and only the columns that changed. It is not reachable from the public API; read it in the SQL editor.
- **ProPresenter relay.** The relay can't sign in, so it sends a device token (`SUNDAY_OPS_DEVICE_TOKEN` in the relay Mac's `.env.local`). Only the token's hash is stored, in `app_private.device_tokens`; create one with `select app_private.create_device_token('ProPresenter relay');`. Without it (or a service key) the relay's runtime saves are refused after 072.
- **Issue logging fixed.** Migration 070 added `issues.reported_by` / `reporter_name`, but browser roles had column-level INSERT only on the older columns, so logging an issue from the app has failed with "permission denied" since Dec 13. 072 grants the two columns and a trigger fills them from the verified session.
- **Tested** against production inside transactions that were always rolled back: every gated table was tried as not signed in, expired session, crew user, relay device and admin for select, insert, update, delete and truncate, and all 41 tables matched the rules above. Unit tests: `tests/sessionFetch.test.ts`.
- **Not covered yet:** Storage bucket policies (`issue-photos`, `production-docs` still accept anonymous uploads/deletes), the separate BFC Production Dashboard tables (`clipboard_items`, `dashboard_*`), and limiting reads of sensitive tables.

## 2026-12-15 — No more glow at the top edge on phones

- **What it was.** The page behind the app (`html`/`body`) was white in light mode and dark gray in dark mode, while the header is the black frame. Phone browsers paint that background into the status-bar / notch area and the pull-down bounce, and iOS Safari tints and fades its top bar from it, so a pale band faded into the black header. The page had no `theme-color`, and the home-screen manifest used `#1a1a1a`, a shade off the `#0b0b0b` frame.
- **Fix.** `html` and `body` now use `var(--frame)` in both themes (`src/index.css`, `src/styles/dark.css`); `index.html` sets `theme-color` `#0b0b0b` and a black iOS home-screen status bar; `manifest.json` theme and background colours match the frame. Screens keep their own white or dark surfaces.

## 2026-12-14 — Stage plots and input lists reach Modules again

- **Why nothing showed up.** The Drive docs sync writes each Sunday's files into that event's Production Documents module, but three things kept it from doing so: the workflow was off from Nov 7 to Dec 13 (Nov 15, 22 and 29 got nothing), GitHub has run only 3 of its hourly `:00` schedules since it came back on Dec 13, and the "Sunday Mornings - IO" sheet is only a shortcut in `01 Sunday Mornings` to a private sheet the service account can't open. That last one threw "File not found" and crashed the whole run, so on Dec 13 nothing after it synced either.
- **One bad file no longer stops the rest.** Each file is synced in its own try; failures are counted and still fail the run at the end so GitHub emails it. A Drive 404 now says to share the file (Viewer) with the service account and that a shortcut doesn't share its target.
- **Schedule moved to :23 past the hour** so GitHub stops dropping most runs.
- The IO sheet still needs to be shared with `sunday-ops-sync@sunday-op-docs.iam.gserviceaccount.com` (a Drive setting, not code).

## 2026-12-14 — YouTube views fill themselves in

- **YouTube views no longer need typing.** `scripts/fetch-youtube.js` was a Sunday-morning live relay that nothing ran, it pointed at a personal channel instead of @BethanyNaz, and it saved peak concurrent viewers rather than views. It is now a one-shot import: it reads the total view count of last Sunday's 9am and 11am streams (the same number shown in YouTube Studio) and saves it to `service_records.youtube_unique_viewers`, the column that has always held the sheet's "YouTube views".
- **Same cutoff every week.** It runs in `attendance-sheet-sync.yml` on Monday at 8 AM CT, right before the sheet sync, which now also fills the Attendance tab's YouTube views cell when it is empty. Typed values in the sheet still win, and a value already in Sunday Ops is kept unless `--overwrite` is passed. Thursday's run does not read YouTube, so a late count never replaces the Monday one.
- **Matching.** Streams are matched by title, then description ("Traditional" = 9am, "Contemporary" = 11am; specials such as "Sing Joy" carry the service in the description), then start time. Rules and tests: `scripts/lib/youtube-views.js`, `tests/youtubeViews.test.ts`.
- **Setup.** Needs a one-time YouTube sign-in by a channel manager (`scripts/youtube-auth.js`, now asking only for `youtube.readonly`) and three GitHub secrets; until then the step warns and skips. A revoked token or a token for the wrong channel fails the job so GitHub emails it, while the sheet sync still runs.
- `scripts/lib/resi-import.js` now exports its event-resolve and `service_records` upsert helpers so both importers write the same way.

## 2026-12-14 — Fix attendance sheet sync header check

- The sync refused to write because it expected the Sunday Ops tab's first header to read exactly "Key"; the sheet says "Key (date|service)". It now accepts any header starting with "Key".

## 2026-12-14 — Sunday Ops now feeds the attendance Google Sheet

- **New Sundays show up on their own.** `attendance-sheet-sync.yml` runs Monday and Thursday mornings and runs `scripts/sync-attendance-sheet.js`. For 9am and 11am services in the last 28 days it adds any missing row to the sheet's Attendance tab and fills empty In person, Church Online views and unique viewers, Avg watch time and Run time cells from Sunday Ops. Typed values are never overwritten; YouTube views stay hand-entered. Dec 13 was missing because nothing did this before.
- **"Sunday Ops" tab kept current.** The same run writes plan title, run and message times, flip time and loudness for those services into the sheet's Sunday Ops tab, which the Attendance plan-title and loudness columns read. Older rows are left alone so past corrections stick.
- **Notification.** The Thursday run fails, and GitHub emails the failure, when a recent Sunday is still missing In person, Church Online unique viewers, YouTube views or Run time. Any sync error fails the job too, and the job checks the sheet's header row before writing.
- Google service-account token code for the new script lives in `scripts/lib/google-sheets-auth.js`. The monthly keepalive now covers the new workflow.

## 2026-12-14 — Dark mode toggle in the top bar, for everyone

- **One tap, top right.** A moon button (sun while dark) now sits in the top bar next to the service status, for every user and role. Before, the only way in was Settings → Appearance, and Settings is only in the sidebar for admins. Still saved per device (`localStorage` key `sundayops.theme`); default stays Light.
- **Appearance card removed from Settings.** The toggle is the one control now; App Settings has a one-line pointer to it. Light/dark is a straight flip, so there is no "Match device" option any more: anyone who had chosen it keeps following their device until they tap the toggle, which then saves an explicit light or dark (`toggleTheme()` in `src/lib/theme.ts`).

## 2026-12-13 — Clean house, part 3: readiness row and a live Run of Show

- **Run of Show knows what is happening now.** During the service window (30 minutes before the first item to 15 minutes after the last), the item whose planned time contains the current time is highlighted with a black bar, a large countdown and a progress bar; finished items dim and strike through; the next item's time turns bold; a red "Live" marker shows in the header and the live item scrolls into view when it changes. Items with no length run until the next item starts. It is an estimate from PCO's planned times, not PCO Live's actual position, and the card says so. Logic in `src/lib/rosNow.ts`, with Deno tests in `tests/rosNow.test.ts` (`npm test` now runs them).
- **Bigger, clearer Run of Show rows.** Titles are 14px and black, times and lengths use tabular numbers, section headers are sentence case.
- **Readiness is one row.** The Event Overview checklist card shows a large percentage (green at 100%) with "x of y checks", then six labelled department bars. Phones now see the department bars too (three across), not just the overall figure.

## 2026-12-13 — Clean house, part 2: no more blue highlights, bigger small text

- **Selection and focus are black and white.** Selected rows, chips, tabs and cards, focused inputs, links and icon-button hovers used blue tints; they now use neutral grays with a black (white in dark) outline or text. The checklist's "All" chip, the Event Overview progress ring and bar while in progress, the Home readiness bar and the "now" dot on the Event Schedule follow the accent too.
- **Blue is kept only where it means something:** the Video department colour, the 9am service colour, intercom momentary vs latching, workbook schedule blocks (event vs other), and spreadsheet cell selection in the Input List.
- **Nothing smaller than 11px.** Every 8 to 11px label (about 160 of them: badges, chips, tab labels, timestamps) is now 12px; the issue count on the phone tab bar is 11px.

## 2026-12-13 — Clean house, part 1: BFC Production black and white

- **One black frame.** The header, desktop sidebar, phone tab bar, loading screen and login screen now share one black (`--frame`), instead of four slightly different ones. The header gets a hairline under it; the phone tab bar's active dot and the sidebar's hover accents are white instead of blue.
- **Primary buttons are black and white.** Save, Add, Submit and the other main actions are black with white text in light mode and white with black text in dark mode (`bg-accent` / `text-accent-ink` / `hover:bg-accent-hover`). Blue now mostly means Video; remaining blue selection and link states are next.
- **Neutral grays.** Tailwind's blue-tinted `gray` is swapped for a true neutral gray (`tailwind.config.js`), and dark mode's palette is neutral black instead of blue-black.
- **Design tokens.** Semantic colours live as CSS variables: light values in `src/index.css`, dark values at the top of `src/styles/dark.css` (`--frame`, `--page`, `--surface`, `--ink`, `--ink-muted`, `--line`, `--accent`, `--accent-hover`, `--accent-ink`), exposed as Tailwind colours of the same names. The `--dark-*` steps used by the dark remaps now build on them.
- Design study and mock-ups: Sunday Ops visual directions page (Direction A, "Clean house").

## 2026-12-13 — Fix "permission denied for table app_config" in Settings

- **Timezone save works again.** Settings saved the church timezone by writing `app_config` straight from the browser, which the database no longer allows ("Failed to save: permission denied for table app_config"). It now saves through a new admin-only Edge Function, `app-config-admin`, which only accepts known keys (`church_timezone`, validated as an IANA zone). The Church Timezone card shows only to admins and its button now reads "Save timezone".
- **Appearance is clearer.** The card now says a tap applies right away and there is nothing to save, so the Save button below it doesn't look like it belongs to Appearance.

## 2026-12-13 — Dark mode

- **Appearance setting.** Settings → App Settings → Appearance: Light, Dark, or Match device (follows the phone or computer). Saved per device (`localStorage` key `sundayops.theme`); default stays Light. `index.html` applies the choice before the page draws, so there is no white flash.
- **How it works.** `src/styles/dark.css` re-maps the light Tailwind utilities the app already uses (gray surfaces, text, borders, and the pale status tints) under `html.dark`, driven by `--dark-*` palette tokens at the top of the file. No component needed `dark:` variants. `src/lib/theme.ts` holds the preference logic.
- Checklist role chips, the role picker in the item editor, and the Event Overview progress ring used hard-coded light colors; they now use classes so they follow the theme. Light mode looks the same as before.

## 2026-12-13 — Issues resolve from Monday.com, reporter name on every issue

- **Done in Monday resolves the issue.** New Edge Function `sync-monday-status` checks the Monday item behind each open issue. When its Status is Done, the issue is marked resolved and shows "Done in Monday.com". It runs every 15 minutes (pg_cron + pg_net) and whenever someone opens the Issue Log. An issue reopened in Sunday Ops stays open while the Monday item remains Done.
- **Who logged it.** Migration `070` adds `reported_by`, `reporter_name` and `monday_done_at` to `issues`. The app records the signed-in person when an issue is saved, the card shows the name next to the time, and the Monday update now starts with "Logged by: <name>". `push-monday-issue` fills the reporter from the verified session if the app did not.
- Migration `071` enables `pg_net`, keeps the cron secret in Vault (checked by `check_monday_sync_cron_secret()`, service_role only) and schedules the 15-minute run.
- Applied and deployed to production on Dec 13, 2026; the first run resolved 24 issues that were already Done in Monday.
- Tests for the reporter line and the Done-sync rules (`planDoneSync`).

## 2026-12-13 — Event Data saves itself

- **Attendance, Runtimes and Loudness autosave.** Entries save 1.5 seconds after you stop typing, when you leave a field, press Enter, leave the tab or switch events. The Save button stays for the confirming tap ("Saved ✓"), and a status line under it shows "Saved at <time>" or what went wrong. The browser asks before closing the page with an unsaved edit. New hook `src/lib/useAutosave.ts` and `SaveBar` component.
- **Runtimes write only what changed.** Saving no longer re-stamps every runtime's capture time; the "Saved at" time on a row updates when that row saves.
- **Fix:** switching to an event with no runtime values used to keep showing the previous event's values; the list now clears.

## 2026-12-13 — Phone-first Home, What's New moves to Settings, IO sheet syncs every Sunday

- **Home is about the event, not tools.** Removed the Home header band and the Global Tools cards; the bottom nav already reaches every main screen. The focus event card is now the first thing on the page. On phones a small "More" row at the bottom links to Workbooks, Settings, New event (managers and admins) and Production Support.
- **Quieter event rows.** Rows show the status pill only for current/today events, plus readiness and active issues; the service type badge and "no issues" signals are gone.
- **What's New moved to Settings.** Release notes are a new "What's New" tab in Settings, with the link to the full changelog.
- **"Sunday Mornings - IO" now syncs.** `scripts/sync-production-docs.js` used to skip the standing input list sheet because its name has no date. It now attaches it to the upcoming Sunday (both services) and re-syncs it when the Drive file changes. Files that follow the dated naming convention are unchanged.

## 2026-12-13 — Collapsible Event Schedule on phones

- On phones, the Event Schedule card on Event Overview (ROS) collapses to one line so the Run of Show sits near the top. Collapsed, it shows the current or next schedule item ("Now: 9:00 AM 1st Service"). Tap to expand. It starts collapsed, and the choice is remembered on the device. Desktop always shows the full card.

## 2026-12-13 — Phone fixes: full-page scrolling, compact checklist header

- **Bottom of long pages was unreachable on iPhone** (reported on the ROS page). The app shell used `h-screen` (100vh), which on iOS Safari includes the area behind the browser toolbar, and the 80px bottom padding was shorter than the floating tab bar. The shell now uses `h-dvh` (falls back to `h-screen`), and the main scroll area reserves `112px + safe-area inset` below content on phones (32px on desktop).
- **Checklist header takes far less room on phones.** One line with "Checklist", the done count and percentage, and icon-only Hide done / Refresh / Edit buttons; the role chips sit in a single horizontally scrolling row instead of wrapping onto two lines. Desktop layout is unchanged.

## 2026-12-13 — Real URLs: refresh and back keep your place

- The current screen and event are now in the URL hash, for example `#/checklist/<event-id>` or `#/overview/<event-id>` (`src/lib/route.ts`). Refreshing, or iOS reloading a background tab, reopens the same screen and event instead of dropping to Home with the focus event.
- Every screen or event change is a browser history entry, so the back and forward buttons (and the back swipe on phones) move between screens and events inside the app.
- Links can be shared: opening a link to an event's checklist opens that event's checklist. A link to an event that no longer exists falls back to the focus event.
- Opening the app without a hash (for example from a home-screen icon) restores the last screen and event used on that device within the past 6 hours; after that it starts on Home with the focus event as before.
- Segments: `home`, `overview`, `checklist`, `issues`, `data`, `modules`, `workbooks`, `settings`. Event screens carry the event id; Home, Workbooks and Settings don't.
- The Home "Event Timeline" and "App Updates" cards now scroll the page instead of changing the URL hash.

## 2026-12-13 — Checklist built for phones, Evaluation removed, crew-facing cleanup

From the December 2026 UX review.

### Checklist
- **Whole row checks the item.** Outside edit mode, tapping anywhere on a row (at least 44px tall) checks or unchecks it; the checkbox is bigger (24px). Items with notes have a separate chevron button that opens the note without checking the item. Rows work from the keyboard (Space or Enter).
- **Role filter remembered.** The selected role chip is saved on the device (`localStorage`), so it no longer resets to All every time the checklist opens.
- **Hide done.** A header toggle hides checked items, remembered per device. A section whose items are all checked shows "All done in this section." Progress counts still include every item.
- **Undo uncheck.** Unchecking an item shows a six-second Undo toast that restores the original person's name and time.
- Removed the "N items remaining before event starts" banner; the header already shows the count and percentage.

### Navigation
- Mobile tab bar: added **ROS** (Event Overview with the Run of Show) and removed Eval. Order: Home, ROS, Modules, Check, Issues, Data.
- Removed Evaluation from the desktop sidebar and the Home focus-event shortcuts.

### Evaluation removed
- Deleted the Evaluation screen (`src/screens/Evaluation.tsx`), the "Needs eval" readiness state and eval signals on Home event cards, and the evaluation section, KPI and second page of the event report export.
- **No data change:** the `evaluations` table and its rows stay in the database. Drop them with a migration later if they are no longer wanted.

### Event Data
- The Weather tab is now admin-only. Weather imports automatically, so crew don't need to see it or its import settings.
- Loudness running averages and the past-10-Sundays history table (with the Full History PDF button) are admin-only. Crew see only the entry form.

## 2026-12-13 — Checklist stays in sync across users

Crew reported checking items that someone else had already checked, because their screen still showed them as open.

- **Root cause:** the Checklist screen subscribed to Supabase Realtime for `event_checklist_completions` and `event_checklist_items`, but those tables were never added to the `supabase_realtime` publication (only the legacy `checklist_*` tables were). Realtime delivered nothing, so other people's checks only showed after a full reload. Migration `069_realtime_event_checklist` adds both tables to the publication (applied to production 2026-12-12). RLS (`public_all`) and anon `SELECT` already allow the anon-key realtime connection to receive the rows; no grant or policy changes.
- **Deletes:** Realtime can't filter DELETE events by column, so unchecks and item deletions are now subscribed unfiltered. Every change event triggers a re-read of the current event's rows.
- **Fallbacks:** the checklist re-reads from the server when the app returns to the foreground, when the device comes back online, after a Realtime reconnect, and every 60 seconds while the page is visible.
- **Manual refresh:** a refresh button in the checklist header, plus pull-to-refresh on touch devices (pull down from the top of the page). The header shows when the list was last updated, and a banner appears if a refresh or a save fails.
- **Concurrent checks:** checking an item now inserts with `ON CONFLICT DO NOTHING`, so if someone already checked it, their name and time stand instead of being overwritten. After every check or uncheck the list re-reads the server, so a stale tap corrects itself. Failed saves no longer leave a false checkmark on screen.
- Out-of-order responses are ignored (a slow poll can't overwrite a newer result, or bleed into a different event).

## 2026-12-12 — Home tool cards top-aligned

- The Global Tools cards on Home now place the label, title and description directly under the icon with the same spacing in every card. Before, the text was pushed to the bottom of each card, so the gap under the icon changed with the length of the description. Cards still share one height per row.

## 2026-12-12 — Event Overview Run of Show full height

- The Run of Show card on Event Overview no longer has its own scroll area (it was capped at 480px). It now grows to fit every plan item and the page scroll bar is the only one, on desktop and mobile. The Event Schedule card beside it keeps its natural height instead of stretching to match.

## 2026-12-12 — Remove Analytics / Data Explorer

- Removed the admin Analytics screen (`src/screens/Analytics/`: Dashboard and Data Explorer), its Home tool card and its sidebar entry. The attendance Google Sheet is now the master record and dashboard; Sunday Ops remains the entry point for attendance, runtimes and loudness.
- Removed the `recharts` dependency, which only the Analytics screen used. The main bundle drops from about 1.3 MB to about 950 kB.
- No data or schema changes: `service_records` and the `analytics_records` view stay, and the Event Data history tabs and Loudness Log still read from them.

## 2026-12-12 — Security revoke, import recovery, and schema reconciliation

### Security

- Migration `068_revoke_public_definer_execute` revokes the default PUBLIC `EXECUTE` on `save_module_input_list_values_bulk`. Migration `066` granted it to `service_role` but never removed the Postgres default, so the anon key could write Input List cells through `/rest/v1/rpc/` without a PCO session. The same revoke covers `seed_event_weather_config`, which only runs as the `events` insert trigger.

### Scheduled imports

- `sunday-analytics.yml` (RESI) now runs on `ubuntu-24.04`. `ubuntu-latest` moved to 26.04, where Playwright 1.46 cannot install Chromium; every Sunday from 2026-10-25 failed.
- Added `workflow-keepalive.yml`, a monthly job that re-enables Weather Import, RESI Analytics Import, Production Docs Sync and itself through the Actions API. GitHub had disabled all three after 60 days without repository activity (last runs about 2026-11-08).
- Added `weather-backfill.yml`, a manual job that runs both weather backfill scripts.

### Schema reconciliation

- Added the 8 migrations applied directly to production on 2026-08-15/16 (`dashboard_*`, `calendar_links_*`, `clipboard_*`), reconstructed from the production migration history. They belong to a separate BFC Production Dashboard client; nothing in this repo uses them.

## 2026-09-08 — Workflow fixes

- Weather Import and RESI Analytics Import moved from Node 20 to Node 24. `@supabase/supabase-js` 2.112 needs native WebSocket (Node 22+), so both imports had failed every Sunday since the 2026-08-04 lockfile bump.
- RESI Analytics Import accepts an optional `date` input on manual runs to backfill a specific Sunday.

## 2026-08-04 — Event and Workbook module system (Phases 1–3)

### Product model and navigation

- Reframed Input List, Production Documents, Crew, Supplies, and Intercom as live modules owned by exactly one Event or one Workbook. Workbooks discover attached Event modules without copying them, and Workbook modules do not appear inside Events.
- Added Event and Workbook module workspaces. Desktop uses owner/module tabs; mobile uses nested accordions so the operator controls which Event and module is open.
- Simplified the Workbook to Schedule, Events, and Modules top-level tabs. Removed standalone Crew, Intercom, Supplies, and Send Update tabs after moving their content into Modules.
- Retired the publication/Send Update workflow because operational documents stay live through the event. Existing schedule snapshots remain preserved as protected historical service data.
- Kept normal module removal recoverable: Managers and Admins archive/restore content rather than deleting it. Archived modules are not silently recreated by folder defaults.

### Access, defaults, and security

- Added server-enforced User, Manager, and Admin access levels in migration `063_user_access_levels`. Users edit live content; Managers also add, rename, reorder, archive, restore, and apply defaults; Admins control access, PCO defaults, PCO Crew sync, financial data, and destructive settings.
- Added the module catalog, exact Event/Workbook ownership constraint, lifecycle metadata, PCO grouping records, and default-module rules in migration `064_module_foundation`.
- Added configurable defaults for the principal PCO groupings. New 9:00 and 11:00 Events default to Input List, Production Documents, Crew, and Intercom; Special Events default to Production Documents and Crew. Existing Events change only when a Manager applies the current defaults.
- Added the shared `app-auth` authorization helper and protected `module-admin`, `module-content`, and `financial-admin` boundaries. Removed the unused shared-password `admin-session` function from source and production.
- Moved authoritative role rates, crew paid status, and supply prices into service-role-only tables in migration `065_financial_data_boundary`. Public compatibility fields are constrained to zero/false, and non-Admin module responses omit all financial values.

### Content migration

- Migration `066_phase_2_module_content` assigned all 143 existing Production Documents to 45 Event modules and moved all 356 Workbook Input List cells into one Workbook module. Drive sync and Input List saves now use canonical module ownership through verified APIs.
- Migration `067_phase_3_operational_modules` made `module_instance_id` canonical for Crew, Supplies, and Intercom while retaining compatibility owner fields for existing integrations.
- The Phase 3 migration preserved 26 Crew rows, 4 Supplies rows, 36 Intercom channels, 109 Intercom assignments, and 42 channel states, with zero rows missing a module owner. Production finished with 6 active Crew, 2 Supplies, and 6 Intercom modules.
- Reused the existing Crew, Supplies, and Intercom components at either Event or Workbook scope. PCO Crew synchronization remains Admin-only and now writes to the active Event Crew module.
- Updated the Workbook packet to collect Workbook and attached-Event modules while keeping financial pages unavailable to non-Admins.

### Verification and deployment

- Revoked anonymous access to all migrated module-content tables, cell-link mutations, and historical schedule versions. Requests without a Sunday Ops session and public execution of the retired publish RPC returned `401` in production probes.
- Authenticated Admin reads returned complete module data. Authenticated non-Admin reads returned operational data with role rates, paid status, supply prices, and totals redacted.
- Passed `npm run verify`: frontend ESLint, Deno lint/check for all functions, 8 tests, the Vite production build, and a production dependency audit with 0 vulnerabilities.
- Passed authenticated desktop and mobile smoke tests against the Ministry Forum workbook, including Workbook/Event module switching, Input List and Supplies values, Crew/pay protection, Intercom pack/channel states, print selection, and mobile accordions.
- Deployed migration `067`, `module-content`, `pco-workbook-crew`, and frontend commit `b2cbe57`. [GitHub Pages run 30966617876](https://github.com/bfcproduction/BFC-Sunday-Ops/actions/runs/30966617876) completed successfully.
- Added the complete production handoff and reconciliation record in `docs/module-system-deployment.md`.

## 2026-08-04 — Input List spreadsheet editing and compact layout

- Pressing Enter in an editable cell now saves and moves to the next editable box below; Tab retains normal browser behavior and moves to the next box to the right.
- Added location-wide input-list cell links. Typing `=` in a workbook-entry cell opens a searchable source picker and clearly confirms that the rule applies to every workbook using that location.
- Linked cells resolve against the active workbook, update immediately when their source changes, retain stable row/column references across renames and reordering, and render as resolved values in workbook print packets.
- Added circular-reference validation and atomic bulk link/value functions in migration `062_input_list_cell_links`.
- Added a spreadsheet-style fill handle. Numbered values such as `Choir 1` continue as `Choir 2`, `Choir 3`, and so on, while non-numbered values copy unchanged and leading zeroes are preserved.
- Dragging a location-linked cell continues numbered source references, allowing `Wireless IEM 1 → Wireless 1` to fill through the remaining IEM rows. Location-wide link fills require confirmation.
- Multi-cell fills and link changes expose an Undo action and save atomically so partial ranges are not left behind.
- Added spreadsheet-style rectangular selection by clicking and dragging across cells. Selected ranges can be copied as tab/newline-delimited data, pasted from Sunday Ops or a spreadsheet, cleared with Delete/Backspace, and undone as one operation.
- Reduced vertical and horizontal padding, tightened headers and inputs, and preserved readable row grouping so the working grid no longer carries excessive whitespace.
- Added per-column minimum and maximum widths. Tables still adapt to the available viewport, but they stop growing once room columns reach 160 px and entry columns reach 210 px; narrow windows retain horizontal scrolling instead of crushing content.

## 2026-07-31 — Secure automatic Monday.com issue mirroring

- Removed the operator checkbox and Low-severity exclusion. When the integration is enabled, every new issue is saved in Sunday Ops first and then mirrored automatically.
- Added migration `059_monday_issue_sync` with durable pending/syncing/synced/failed delivery state, preserved `not_requested` history, stale-attempt recovery, and service-role-only control of sync metadata.
- Protected `push-monday-issue` with the existing Sunday Ops session. The function now accepts only an issue ID, fetches canonical issue/photo data server-side, restricts requests to POST, and rejects unauthorized callers.
- Added atomic attempt claims, Monday's deterministic `Idempotency-Key`, stored-item reuse, and a required `Sunday Ops Issue ID` board column so concurrent, timed-out, and later retry paths reconcile to one Monday item.
- Added visible delivery states and retry controls to open and resolved issue cards. Monday.com failure remains non-fatal to the Sunday Ops issue.
- Added five focused Deno tests for input validation, Monday content construction, retry state, item reuse, and external-ID column values. Production build, scoped ESLint, and Deno check/lint pass.
- Applied migration `059` to the linked production Supabase project and deployed `push-monday-issue` with JWT verification enabled. A read-only schema probe passed, and a request without `x-session-token` returned `401` without creating or editing an issue.
- Added and deployed migration `060_monday_sync_legacy_insert_compat`, preserving the currently deployed frontend's explicit `pushed_to_monday: false` insert while keeping the authoritative sync status, Monday item ID, attempts, errors, and timestamps unavailable to browser roles.
- Added the Monday board's `Sunday Ops Issue ID` text column and configured `MONDAY_ISSUE_ID_COLUMN_ID` in Supabase. The configuration restart produced active function version 19, all five Monday settings are present, and an unauthenticated production probe still returned `401`.
- Deployed the automatic-mirroring frontend through GitHub Pages and confirmed the authenticated production UI saves issues before attempting external delivery.
- Added and deployed migration `061_issue_photos_permissions`, which explicitly grants browser photo management to `anon`/`authenticated` and server-side photo-path access to `service_role`. The production smoke test surfaced the missing service-role grant before any Monday request was made.
- Retried the same failed production issue after the permission repair. Sunday Ops recorded `synced`, the Monday board contained exactly one matching item with one update and the correct issue UUID, and the retained smoke-test issue was marked resolved.

## 2026-07-31 — Security inventory and containment plan

- Completed a read-only inventory of Supabase database and Storage policies, browser data paths, Edge Function caller validation, public RPCs, and workbook financial-data handling.
- Documented the custom Planning Center session versus Supabase anon-role boundary and classified each public data domain as an authenticated operation, transitional compatibility path, or security gap.
- Confirmed representative deployed read exposure without printing record values or making production writes.
- Prioritized Monday.com function authorization, raw financial-data isolation, high-impact administrative writes, restricted analytics/evaluation reads, and signed application identity as staged containment releases.
- Added `docs/security-inventory.md` and updated the F2 roadmap status. This entry records discovery only; it does not claim that the identified permission changes have shipped.

## 2026-07-31 — Production Docs and Event Overview simplification

- Production Docs now opens the active document directly instead of placing every file inside an accordion. Document-type tabs remain, and tabs with multiple files use one compact document selector rather than stacking several full viewers.
- Preserved desktop PDF controls, the mobile Google Docs Viewer, external-open links, Drive sync indicators, and the existing admin upload, link, and delete workflows.
- Removed the redundant Quick Actions section from Event Overview. Checklist, Issues, Event Data, and Evaluation remain available through desktop and mobile navigation; the progress, schedule, Run of Show, and high-priority issue alert retain their established order.
- Added `docs/product-roadmap.md` as the durable record of confirmed product decisions, dependencies, acceptance criteria, and future-session handoffs.
- Production build and scoped lint passed. The updated screens were checked at desktop and mobile viewport sizes without mutating production event data; live crew/device verification remains a post-deploy check.

## 2026-07-31 — Workbook crew role matching and typography

- Fixed PCO crew-role matching for department-prefixed positions such as `Audio: A1`, `Lighting: Designer`, and `Video: Technical Director`. These now resolve to the configured Sunday Ops roles `A1`, `Lighting Designer`, and `Video TD`, allowing paid assignments to use the correct hourly rate after the next PCO crew sync.
- Paid assignments with no matched local role or a zero hourly rate now show an explicit warning instead of a misleading `$0.00` value.
- Unmatched PCO positions now display as **Not assigned** in the Role column instead of showing PCO role text that looks like a successful local role assignment.
- Crew rows now start in Planning Center assignment order and can be reordered by dragging within each event. Manual ordering is persisted and protected from later PCO syncs by migration `055_workbook_crew_manual_order`; manually added or newly synced rows append without disturbing an existing custom order.
- Replaced per-person edit pencils with one page-level **Edit crew / Done** mode. The default roster is fully read-only; edit mode exposes inline role, call, release, and Paid/Volunteer controls plus drag handles, Add Crew, and manual-row deletion. Inline changes autosave, so bulk roster cleanup no longer requires opening a modal for every person.
- Standardized every event roster onto the same fixed column grid, so Type, Hours, and Pay remain aligned whether an event contains paid dollar amounts or only volunteer dashes.
- Call, Release, Hours, and Pay values on the Crew tab now use the app's normal font instead of the monospace font.
- Crew, Intercom, and Supplies workbook tabs are now visible to non-admins in read-only mode. Crew hides the Type and Pay columns plus the total-pay section for non-admins, while admin editing and PCO sync controls remain protected.
- Non-admin workbook packets can include non-financial Crew call sheets, Intercom grids, and Supplies pages, but the business-office crew-pay option is not shown and the export path rejects that section for non-admins.
- PCO crew rows now retain a roster display name, with migration `056_workbook_crew_display_names` backfilling existing linked users so non-admins can see names without access to the protected user directory.
- Supplies now use the app's standard font for row numbers, quantities, prices, line totals, and the estimated total. The Item column is wider, and quantities are restricted to whole numbers in both the editor and database; migration `057_workbook_supplies_whole_quantities` rounds legacy fractional values to the nearest whole number before enforcing the constraint.
- Intercom talk controls now include **Latch/Momentary** alongside Momentary and Latch. Every normal channel also has an independent **Listen / Listen on Talk / Off** receive control, while Program is modeled and displayed only as an on/off audio-feed checkbox. Role defaults, event grids, read-only views, and printed Intercom packets all use the expanded states; migration `058_intercom_talk_listen_program_modes` preserves existing assignments and converts prior Program selections to enabled feeds.

## 2026-07-30 — Workbook Input Lists and Crew Workflow Cleanup

- Added an Input List tab to every workbook. Room-defined infrastructure is displayed as plain read-only values while workbook-entry cells autosave production-specific source, device, person, destination, and monitor assignments.
- Added a dedicated top-level **Workbook Settings** area and split its growing configuration into focused tabs for Locations, Departments, Schedule Types, Crew Roles, Intercom, and Input Lists.
- Input List settings support reusable room sections, configurable room-defined/workbook-entry columns, and drag ordering for sections, columns, and every room connection row.
- Added Audio Input, Audio Output, Monitor Output, Network, Fiber, and BNC connection types.
- Seeded a Sanctuary starter configuration from the existing Sunday-morning I/O worksheet while leaving production-specific assignments blank.
- Added Input Lists as selectable pages in the existing whole-workbook Print / PDF packet, with no standalone print action.
- Added migration `053_workbook_input_lists`.
- Grouped all connections that share the same primary room value (such as a floor box) even when their connection types differ, and added migration `054_group_input_list_connections` to normalize existing room inventories.
- Input List print pages now split each section into two balanced tables side by side, keeping each room group in one print column.
- Workbook packets now print on Letter portrait pages with consistent continuation-page margins, and Input List tables use larger type while retaining the two-table layout.
- Input Lists now show each repeated room or floor-box label as one vertically merged group cell. The visible Type column was replaced by a labeled, print-safe color system for Audio Input, Audio Output, Monitor Output, Network, Fiber, and BNC connections.
- Input List fills now mirror the original Sanctuary I/O sheet: white inputs, light-gray monitor outputs, medium-gray audio outputs, dark-gray network/BNC rows, and yellow fiber rows. Print spacing and type were rebalanced against populated workbook data so body rows remain single-line and headers wrap only between complete words.
- Workbook Crew sync now imports only assignments from each linked PCO plan's **Production** team. Previously imported worship-team assignments are removed during the next automatic or manual sync.
- Crew call and release times can now be edited directly in the roster table. Each time field saves when focus leaves it, with inline saving and error feedback; the full edit dialog remains available for person, role, event, and pay details.

## 2026-07-29 — PCO crew sync + event timing cleanup

- Removed the workbook-only event end-time field from attached event rows. Planning Center remains the owner of event timing; the Events tab now saves only the workbook location assignment.
- Added automatic Crew-tab synchronization from each attached event's linked PCO plan.
- PCO assignments are matched to existing Sunday Ops users by PCO person ID and to configured roles by position name. Unmatched positions retain their PCO label instead of disappearing.
- Imported crew remain editable for Sunday Ops-specific call/release times, paid status, and local role mapping. PCO-owned roster additions/removals are reconciled each time the Crew tab opens, with a manual **Sync PCO** retry action.
- Added migration `052_workbook_crew_pco_sync` and the protected `pco-workbook-crew` Edge Function.

## 2026-07-29 — Simplified Workbook Events

- Removed the passive Rooms / Locations reference block from the Events tab.
- Replaced the searchable existing-event attachment manager with one focused **Add Event** action above the attached workbook events.
- Workbook event creation is now Planning Center-only. The picker opens directly to PCO plan folders; manual events remain available elsewhere in Sunday Ops, while non-PCO production activities belong on the workbook Schedule.
- PCO plan lists now exclude dates before the workbook start date and sort chronologically by date and time.
- Removed the redundant read-only date and time fields from the workbook event confirmation because PCO owns that schedule data.

## 2026-07-26 — Workbook library, production ordering, and event manager

### Workbook navigation

- Added a dedicated workbook library between Home and an individual workbook so productions can be selected, created, and managed before opening the focused workspace.
- Removed the permanent workbook-switching rail from the workspace. An **All Workbooks** control now returns to the library, giving the schedule and other workbook tools the full content width.

### Production Config ordering

- Locations, Departments, Schedule Item Types, and Roles can now be reordered by dragging them in Settings → Production Config.
- The saved order is persisted and respected by workbook chips, selectors, schedule views, and role/type choices.

### Workbook Events

- Replaced the single event dropdown with a searchable, multi-select event manager.
- Unattached events within the workbook date range appear first with their name, date, time, and event type. Other dates are kept in a collapsible list ordered by proximity to the workbook range.
- Events already attached to another workbook are excluded with an explanation instead of appearing as ambiguous choices.
- Added workbook-aware event creation: admins can enter an event manually or choose a Planning Center plan. The workbook start date is prefilled, matching PCO dates are prioritized, and the new event is attached to the workbook as part of the same insert.
- Sorted attached workbook events chronologically and added an attached-event count.
- Fixed the create-event modal layering on mobile so its footer remains usable above the floating navigation.

### Verification

- Production build passed (existing large-chunk warning only).
- ESLint passed for all touched TypeScript files.
- Desktop and 390 × 844 mobile flows were visually checked without mutating production event data.

## 2026-07-26 — Crew pay per event + role departments

### Changed

- Crew pay is now billed **per event** (each crew row's call→release × role rate) and embedded directly in the crew list, which is now a **table grouped by event** with columns: Name, Role, Call, Release, Paid/Volunteer, Hours, Pay.
- Added a **Total pay** section at the bottom of the Crew tab: every crew member across the whole workbook with summed hours and pay, plus a grand total. The business-office report matches this per-person payroll list.
- Pay is computed client-side in the admin-only Crew tab; the `workbook-pay` Edge Function stays deployed for when raw role rates are locked down (per-event gap-pay is now handled by entering a single crew row that spans the gap).

### Settings

- Each **role** can now be assigned a **department** (Settings → Production Config, migration `049_roles_department`).
- Removed the "paid by default" option from roles — paid/volunteer is set per crew assignment.

## 2026-07-25 — Workbook Supplies shopping list

- Added an admin-only **Supplies** tab to Workbooks for bottled water, coffee, communion supplies, candles, flowers, décor, and any other event purchase.
- Each item includes item name, description, quantity, unit price, optional department, and optional purchase link, with calculated line totals and a workbook estimated total.
- Supply items update through the workbook's Realtime subscription and remain workbook-wide rather than tied to one event.
- Added Supplies as a selectable page in the unified workbook Print / PDF packet.
- Added migration `051_workbook_supplies`.

## 2026-07-25 — Workbook Intercom Grid + unified print packet

### Intercom Grid

- Added an admin-only, event-scoped **Intercom** tab to Workbooks. It pulls the selected event's crew plus whole-day crew, collapses duplicate roster rows for the same person, and keeps open/TBD positions distinct.
- Each crew assignment supports **No intercom**, **Wired**, or **Wireless** plus a three-state channel cell: Off → **Momentary** → **Latch**.
- Added account-level wired/wireless availability counts with over-capacity warnings.
- Added a reusable master channel list plus event-only channel columns. Removing a column from an event does not delete it from the master list.
- Added per-role starting defaults in Settings → Production Config. Defaults are copied when a role first appears in an event grid; later changes do not overwrite an event's assignments.
- Added migration `050_workbook_intercom` for the configuration, event-column, assignment, and channel-mode tables. The schema intentionally leaves a future attachment point for individually tracked equipment.

### Workbook printing

- Replaced separate schedule/call-sheet/pay print entry points with one workbook-level **Print / PDF** packet builder.
- The packet lets an admin choose Detail Schedule, Intercom Grids, Crew Call Sheets, and Business-Office Pay Report pages. Non-admins retain schedule printing without financial pages.
- Intercom pages print one landscape grid per event with pack usage, Momentary/Latch legend, channel totals, and capacity warnings.

### Verification

- Touched-file ESLint passed.
- TypeScript no-emit check passed.
- Production build passed (existing large-chunk warning only).
- The generated landscape packet was visually reviewed with representative schedule, Intercom, call-sheet, and pay data.

## 2026-07-25 — Workbook crew pay (admin-only) + business-office report

### Summary

Crew pay computation and a printable business-office report, served through a new admin-verified Edge Function so per-person pay and totals are only ever returned to verified admins (non-admins get 401) — consistent with the app's existing admin-function pattern.

### Completed

- **`workbook-pay` Edge Function** (deployed): verifies the PCO session + `is_admin`, then computes pay for a workbook. Pay model — a person's on-clock span per day (first call → last release, gaps included), rounded to the nearest half hour, × the role's hourly rate; paid crew only; the higher rate is used when a person fills two roles in a day. Returns per-person day breakdowns and workbook totals.
- **Crew tab pay summary** (admin-only): per-person totals + grand total, recomputed as crew, times, and rates change.
- **Business-office report**: a printable per-person pay breakdown export.

### Deferred

- Revoking anon read of the raw `roles.hourly_rate` — the destructive part of the security hardening (cross-deploy ordering risk), left as a small deliberate follow-up. Per-person pay and totals are already admin-gated via the Edge Function; this would additionally hide the raw per-role rate from the anon key.
- Verify the pay math against a real paid crew before trusting a payroll report — the Edge Function couldn't be runtime-tested.

## 2026-07-25 — Workbook v2 Phase 2a (crew roster + call clustering)

### Summary

Starts the crew half of the Workbook: the crew roster and call/release clustering on the schedule. Pay math, PCO profile pull, PCO assignment push-back, and the per-person call sheet are deferred to later Phase 2 passes (some gated on the Phase 3 security work).

### Completed

- **Crew roster** (migration `047_workbook_crew`): a new admin-only Crew tab per workbook. Add crew as a real PCO user, a manually-entered guest, or an open/TBD slot — each with a role (from Production Config), a day (and optional event), call time, release time, and a paid/volunteer flag (defaults from the role; admin-only, no pay math yet). Grouped by day with edit/delete.
- **Call/release clustering**: crew who share a call time on a day collapse into one "Crew call · N" row on the schedule (and likewise "Crew release · N"), listing each person and role. Shown on the Detail schedule; excluded from the room/department grids.
- **Per-person call sheets**: a "Call sheets" button on the Crew tab opens a printable doc with one section per crew member — their per-day call/release, role, and event. Crew avatars (existing PCO `avatar_url`) now show on the roster.

### Deferred

- **PCO assignment push-back** (assign in Sunday Ops → write to PCO without invites): held pending verification of the exact Services API write endpoint and its notification behavior — it writes to production PCO and can't be tested blind without risking volunteer notifications.
- **PCO phone/address pull** (PII) and **pay totals**: gated on the Phase 3 security hardening. Crew avatars are already covered (they're pulled at login).

## 2026-07-25 — Workbook v2 Phase 0 + Phase 1

### Summary

Begins building out the Workbooks feature per the "Workbook v2" plan: an account-level reference-data layer managed in Settings, a rebuilt schedule-item modal, and side-by-side schedule views on a shared time axis.

### Phase 0 — Production Config reference data (migration `045_production_config`)

- New account-level tables `locations`, `departments`, `roles` (name + hourly_rate + is_paid_default), and `schedule_item_types` (managed, extensible; seeded from the old enum).
- Unified location references onto the account `locations` table: dropped per-workbook `workbook_locations`, repointed the schedule-item and event location FKs, updated the link-validation triggers, and dropped the `item_type` CHECK so types are extensible.
- New `Settings → Production Config` (admin only) manages all four lists; roles include rate + paid-default (admin-only, not shown to volunteers).
- Rebuilt the Add Schedule Item modal: location picker, managed Type dropdown with inline "add new", department toggle-chips, and "Workbook-level item" relabeled to "Belongs to: Whole production / [event]".
- Day-N headers (Day 1 = the workbook's earliest event date) on the schedule views.

### Phase 1 — Schedule time-grid views

- New `ScheduleTimeGrid` component: the **By Room** and **By Department** views now render on a shared vertical time axis (time down the left, one column per room/department, items positioned by actual start/end), replacing the previous independent-list layout.
- Overlapping items within a single column are lane-packed side by side and flagged as conflicts — the overlap is the visible clash.
- Per-day grids with Day-N headers; PCO/event blocks render read-only (lock icon); untimed items are counted and excluded from the grid.
- **PCO plan-time import:** each linked event's scheduled **plan times** (the service block, rehearsals, etc.) are pulled from PCO (via `fetchPcoPlanTimes`) and rendered as read-only rows across the Detail, By Room, and By Department views — converted to church-local time, positioned on the grid, and refetched on load so they stay in sync with PCO (never stored). A service shows as one block start-to-end; when an event has plan times they replace its single principal block. (Corrected from an initial pass that pulled the run-of-show *items* — every song/element — which was too granular for the schedule.)
- **Room + department on PCO times** (migration `046_workbook_pco_time_meta`): PCO plan times stay read-only, but each can be assigned a room and departments via an "Assign" control on the row. The annotation is stored in an overlay table keyed by the stable PCO plan-time id (the time itself is never stored), so assigned times land in the correct room/department columns on the grid.
- **Send Update:** "Publish Version" is reframed into "Send Update". The workbook stays live for the daily team; Send Update snapshots the schedule (reusing `workbook_schedule_versions`), diffs it against the last sent version, and shows a copyable change summary — added/removed items, time moves, room and department changes, and event-time changes (e.g. "Load-in: time 8:00 AM → 7:30 AM"). The first send creates the v1 baseline; version badges now read "Sent v{n}". Distribution is manual for now (copy the summary and send it however you like).
- **Phase 1 is complete.** Remaining Workbook work moves to Phase 2 (crew list).

---

## 2026-07-24

### Summary

Two field-reported fixes: manual service data is now saved on Enter, and users can sign in as a different person on a shared device.

### Completed

- **Service data saves on Enter/Return** — On Runtimes, Attendance, and Loudness, pressing Enter in any manual-entry field now saves immediately (and blurs the field for a visible "Saved" confirmation). Previously data typed without clicking Save was lost on navigation. Reported after a Stage Flip time entered without Save disappeared. Files: `src/screens/ServiceData/Runtimes.tsx`, `Attendance.tsx`, `LoudnessLog.tsx`.
- **PCO "Log in as someone else"** — Added an account-switch path so a different user can sign in when a Planning Center session is already active on the device. Default login stays the fast one-tap path; a new button on the login screen calls PCO with the `openid` scope and `prompt=select_account` to force the account chooser. Root cause was that the standard login sent no `prompt`, so PCO silently re-approved the device's active account. Frontend-only (`src/lib/pcoAuth.ts`, `src/context/AuthContext.tsx`, `src/context/authState.ts`, `src/App.tsx`, `src/components/auth/LoginScreen.tsx`); the pco-auth edge function ignores the extra id_token, so no redeploy is required. Two pre-existing reauth buttons (`QuickCreateModal.tsx`, `Dashboard.tsx`) were wrapped to keep the fast path.

### Notes

- `prompt=select_account` behavior should be verified against a real PCO login on a device with an active session before relying on it.
- The default log-out → log-in path still uses the active PCO account by design; switching requires the new button.

### Next

- Consider save-on-blur or an unsaved-changes warning on service data screens — Enter-to-save only helps if the operator presses Enter; the original loss was from navigating away.

---

## 2026-05-25 (Session 22) — reconstructed 2026-07-24

### Summary

Documents three changes that shipped to `main` on 2026-05-25 after the Session 21 writeup and were never recorded at the time. Reconstructed from git history on 2026-07-24. All are live in production.

### Completed

- **Analytics opt-in (`043_include_in_analytics`, commit `e950805`)** — Added `events.include_in_analytics`. Sunday services default to `true`; all other event types default to `false` and opt in at creation. Rebuilt the `analytics_records` view to include only opted-in events plus legacy `service_records` rows with no `event_id` (pre-events historical data). Shipped alongside PCO-first event creation and Data Explorer changes.
- **Service-type PCO uniqueness (`044_service_types_pco_unique`)** — Partial unique index on `service_types.pco_service_type_id` (where not null) to prevent linking the same PCO service type twice while still allowing multiple unlinked rows.
- **Workbooks foundation (`workbook_scheduler_foundation`, commit `f89317d`)** — First working version of a scheduling layer above events for multi-event / multi-day productions. New tables `workbooks`, `workbook_locations`, `workbook_schedule_items`, `workbook_schedule_assignments`, `workbook_schedule_versions`, plus the `publish_workbook_schedule()` RPC and `events.workbook_id` / `workbook_location_id` / `event_end_time` columns. Frontend: `src/screens/Workbooks.tsx` (~1,025 lines), `src/lib/workbooks.ts`, `src/lib/generateWorkbookScheduleHtml.ts`, new types, and sidebar/mobile/Home wiring. Typed schedule items, crew assignments, publish/versioning, and printable HTML export. Admin-gated writes.

### Next

- Exercise Workbooks against a real production; capture gaps and next increment.
- Workbook sub-tools (stage plot, input list, crew-hours math, intercom grid, camera plot, LED builder, content checklist) remain unbuilt.

---

## 2026-05-25 (Session 21)

### Summary

Service data legacy cleanup and architectural simplification. All `sunday_id` fallback reads removed from the five service data screens. Attendance and Loudness simplified from a dual-write pattern (individual table + `syncToServiceRecords`) to writing directly to `service_records`. LoudnessLog history and Full History PDF export migrated to read from `analytics_records` / `service_records`, fixing a bug where the PDF was only exporting legacy Sunday-level rows and missing all modern event-native data.

### Completed

- **`Attendance.tsx`** — reads and writes directly to `service_records` by `event_id`. Removed the `attendance` table read/write and `syncToServiceRecords` call. Notes field removed (no column in `service_records`). `sundayId` fallback path removed.
- **`LoudnessLog.tsx`** — reads and writes directly to `service_records`. Removed the `loudness` table read/write and `syncToServiceRecords` call. History panel rewired to query `analytics_records` (was reading from `loudness` table via a custom `loadHistory` + `flattenHistory` path). Full History PDF export fixed to read from `service_records` grouped by date — now includes all event-native loudness data.
- **`Weather.tsx`** — removed `sundayId` fallback from the current-event load. Weather data display still reads from the `weather` table (which carries wind/humidity/fetched_at detail not in `service_records`); config still writes to `weather_config`.
- **`Runtimes.tsx`** — removed `sundayId` fallback from `loadValues` and the `sundayId` save branch. Runtimes still write to `runtime_values` and sync summary fields to `service_records` via `syncToServiceRecords` (necessary because the per-field structure doesn't fit `service_records` columns). `sundayId: null` passed to sync call.
- **`Evaluation.tsx`** — removed `sundayId` fallback from the evaluation query. Removed the unassigned-historical-evaluations warning banner (confirmed 0 orphan rows remain). Stream analytics stub left as `null` pending separate cleanup.

### Verification

- `npm run build` passed. Only the pre-existing large chunk size warning.
- Confirmed against Supabase: `runtime_values` and `evaluations` already had 0 `sunday_id`-only rows; `attendance` had 1 orphan row (a March 29 duplicate); `weather` had 4 orphan rows; `loudness` had 146 historical rows that now serve as read-only history via `service_records`.

### Next

- Live-verify YouTube relay on a real Sunday stream.
- Stream analytics in Evaluation still reads from `stream_analytics` via `sunday_id` — separate cleanup item.
- AI "Ask a Question" Analytics tab.

---

## 2026-05-02 (Session 19)

### Summary

Started the event-native compatibility cleanup after the Home / Events IA work. This pass removes dead legacy UI surfaces, fixes standalone event creation so new template-backed checklists use the unified `events.id` path rather than the old `special_events` bridge, and migrates regular Sunday services onto per-event checklist snapshots.

### Completed

- Updated `src/lib/supabase.ts`.
  - `createEvent()` no longer creates a `special_events` row for new standalone events.
  - Standalone event template seeding now inserts `event_checklist_items.event_id = events.id`.
  - `getOrCreateTodayEvents()` and Sunday `createEvent()` now seed `event_checklist_items` snapshots from the service-type checklist blueprint.
  - Added `ensureEventChecklistSeeded()` so existing Sunday events can lazily get a snapshot if the migration has not touched them yet.
  - Removed deprecated `createSpecialEvent()`, `getSpecialEventByDate()`, and `getOrCreateSunday()` exports.
- Added `supabase/migrations/042_event_checklist_snapshots_for_sundays.sql`.
  - Adds `role` to event checklist/template rows.
  - Snapshots existing Sunday `checklist_items` into `event_checklist_items`.
  - Copies legacy `checklist_completions` into `event_checklist_completions` by matching each event snapshot row to its source checklist item.
- Removed dead legacy UI files:
  - `src/screens/EventChecklist.tsx`
  - `src/components/admin/SpecialEventManager.tsx`
  - `src/screens/ServiceData/Reporting.tsx`
- Simplified active session context.
  - Removed the legacy `eventId` and `sessionType` fields from `SundayContext`.
  - `Checklist` now uses the event checklist tables for Sunday services and standalone events.
  - `Home` and `SessionPicker` classify standalone events from `serviceTypeSlug` instead of `legacySpecialEventId`.
- Updated Home, Dashboard, and report export checklist signals.
  - Home readiness/checklist counts now read `event_checklist_items` / `event_checklist_completions` for every visible session.
  - Dashboard progress and role bars now read the active event checklist snapshot.
  - Report export now uses event checklist snapshots for Sunday services and standalone events.
- Updated `TemplateManager` so reusable template items can preserve and edit checklist roles.
- Fixed PCO-linked event times for standalone events.
  - `pco-plans` now returns event times from PCO `plan_times`, not the misleading `sort_date` timestamp.
  - Quick Create stores the selected PCO plan time into `events.event_time`.
  - `pco-sync` refreshes stored event times for linked events.
  - `pco-plan-times` and `pco-plan-items` now try all configured PCO service type ids when an older event was linked under the wrong Sunday Ops type.
- Removed the retired `fetchReportData()` / legacy Service Data reporting wrapper from `src/lib/reportData.ts`; Settings report export remains event-native through `fetchEventReportData()`.
- Updated README notes for the first cleanup slice and the remaining compatibility work.

### Verification

- Focused ESLint passed for touched app files with the existing `react-hooks/exhaustive-deps` warning in `src/App.tsx`.
- `npm run build` passed. Vite still reports the existing large chunk warning.
- Deployed updated PCO Edge Functions (`pco-plans`, `pco-sync`, `pco-plan-times`, `pco-plan-items`) and ran one production PCO sync.

### Next

- Continue removing legacy Sunday fallback reads from the remaining data tabs once attendance/runtime/loudness/evaluation coverage is fully event-native.
- Live-verify the YouTube relay and standalone/event-scoped runtime behavior.

---

## 2026-04-26 (Session 18)

### Summary

Home/navigation refinement and publish closeout. Reworked the new Home layer from an event picker into a true app hub, added a public-facing "What's New" update surface, removed redundant dashboard-style clutter, and pushed the accumulated local Home/evaluation work to GitHub.

### Completed

- Refined `src/screens/Home.tsx`.
  - Home now leads with Global Tools: Event Timeline, Analytics for admins, Production Support, App Updates, Settings for admins, and Create Event for admins.
  - The focus/next event card is full width and remains the main entry into event-scoped work.
  - Removed the top metric cards, the Home tagline, the Operations Snapshot card, and the duplicate blue **New Event** button.
  - Kept current/upcoming events, recent events, and app update notes below the global/tooling layer.
- Updated desktop sidebar behavior in `src/components/layout/Sidebar.tsx`.
  - On Home, the sidebar shows global navigation instead of immediately presenting the selected event workspace.
  - Event Workspace navigation appears after entering an event-scoped screen.
- Added reusable release-note data in `src/lib/releaseNotes.ts`.
  - Home renders the blog-style **What's New** cards from shared data.
  - The login screen renders a compact public **What's New** panel before sign-in.
- Updated `src/components/auth/LoginScreen.tsx` with the public update panel.
- Confirmed the PCO local redirect issue was caused by previewing on `127.0.0.1:5176`; the local preview should use `http://localhost:5173/BFC-Sunday-Ops/`.
- Pushed the local work to GitHub:
  - `bde22de` — Add home-first events navigation
  - `79ac0d5` — Document evaluation visibility follow-up
  - `0d834a0` — Refine home navigation mock
  - `b8d66a2` — Remove duplicate home new event button

### Verification

- `npx eslint src/screens/Home.tsx src/components/layout/Sidebar.tsx src/components/auth/LoginScreen.tsx src/lib/releaseNotes.ts` passed during the Home mock work.
- `npx eslint src/screens/Home.tsx` passed after final Home cleanup.
- `npm run build` passed after each Home cleanup. Vite still reports the existing large chunk warning.
- Local in-app browser preview confirmed the login **What's New** panel and the Home navigation mock during review.

### Notes

- `.claude/` remains untracked local state and was intentionally not pushed.
- The release notes are currently hardcoded in `src/lib/releaseNotes.ts`; a future public changelog route or markdown-driven feed would make this easier to maintain.
- GitHub push completed successfully to `main`.

### Next

- Consider turning **What's New** into a first-class public page instead of only a Home/login panel.
- Continue the event-native compatibility cleanup so internal data paths no longer need Sunday-shaped vs standalone-event-shaped branches.
- Decide whether evaluation response privacy needs backend/RLS enforcement beyond the current admin-only UI path.

---

## 2026-04-26 (Session 17)

### Summary

Evaluation visibility follow-up and local closeout. Confirmed that submitted evaluation rows exist in Supabase, are event-linked, and appear in exported reports. Updated the Evaluation screen so admins can review responses directly in the app while non-admin operators can still submit evaluations without seeing submitted response text. Committed the Home / Events navigation work locally but did not push to GitHub.

### Completed

- Verified production evaluation data with the app's anon Supabase key:
  - recent evaluation rows exist
  - rows are linked to unified `events.id`
  - the exact event-scoped query used by the Evaluation screen returns submitted notes
- Updated `src/screens/Evaluation.tsx`.
  - Response summary now appears near the top of the Evaluation screen for admins.
  - Admins can see submitted notes, response counts, feel badges, and broken-moment detail.
  - Non-admins can submit evaluations but do not render the response panel.
  - Non-admin Evaluation screens skip the response-read query entirely.
  - Evaluation read failures now surface as visible errors instead of silently looking empty.
- Confirmed event report export includes evaluation responses.
- Created local commit `bde22de` (`Add home-first events navigation`) and intentionally did not push.
- Updated `README.md`, `CHANGELOG.md`, and the Obsidian project note for the current state.

### Notes

- The current response privacy change is enforced in the app UI path. If response privacy needs to be enforceable against direct Supabase API access, the next step is to move evaluation response reads behind a protected admin Edge Function or tighten RLS around `evaluations` while preserving public insert.
- `.claude/` remains untracked local state.

### Verification

- `npx eslint src/screens/Evaluation.tsx` passed.
- `npm run build` passed. Vite still reports the existing large chunk warning.
- Alan confirmed the Evaluation UI and report export behavior in the local app.

### Next

- Push/deploy local commit `bde22de` when ready.
- Decide whether evaluation response privacy needs database-level enforcement, not only UI-level enforcement.

---

## 2026-04-25 (Session 16)

### Summary

Navigation/IA session focused on making Sunday Ops feel event-first instead of dropping users directly into one selected event's tabs. Added a first-class Home / Events layer, preserved the existing event workspace screens as drill-down destinations, and cleaned up visible language so the product treats Sunday services and standalone/non-Sunday services as one unified event model.

This work is committed locally as `bde22de` and is not pushed or deployed yet.

### Completed

- Added `src/screens/Home.tsx` as the default landing experience.
  - Shows the focus event, current/upcoming/recent event lists, and system counts.
  - Event rows include status, readiness, checklist progress, active issue signal, and evaluation signal.
  - Event cards open the selected event workspace instead of relying on the event picker modal as the main entry path.
- Updated `src/App.tsx` so the app starts on Home and the header logo returns to Home.
- Updated desktop navigation in `src/components/layout/Sidebar.tsx`.
  - Added **Home / Events** as the top-level entry.
  - Split navigation into selected event context, **Event Workspace**, and **Global** sections.
  - Renamed visible event-scoped destinations to `Event Overview`, `Event Data`, etc.
  - Removed visible `Selected Service` / `Special Event` phrasing from the navigation layer.
- Updated mobile navigation in `src/components/layout/MobileTabs.tsx` so Home is the primary mobile event-selection entry point.
- Updated `src/components/layout/SiteHeader.tsx` mobile event switcher labels and header action to match the Home-first model.
- Updated `src/components/layout/SessionPicker.tsx` so the picker presents one unified event list instead of separate Sunday/special rows.
  - Event rows now show title, date, time or `Time TBD`, and neutral event type labels.
- Updated `src/components/layout/QuickCreateModal.tsx` copy from `Service Type` / `Special` language to `Event Type` / `Standalone Event`.
- Updated `src/screens/Dashboard.tsx` visible copy from `Gameday Overview`, `Today's Schedule`, and `Service Data` toward event-scoped language.
- Fixed local PCO OAuth redirect normalization in `src/lib/pcoAuth.ts` so local `127.0.0.1` redirects are sent to the registered `localhost` redirect URI.
- Removed the misleading **Latest Evaluation** shortcut from Home's system panel.
- Confirmed the Home system-panel **Analytics** shortcut only renders for admins.
- Updated `README.md` to document the Home / Events layer, unified event model, admin-only analytics shortcut, and the next compatibility cleanup.

### IA Notes

- Top-level model: **Home / Events** is the default surface for selecting and understanding events.
- Event-scoped model: once an event is selected, existing detailed screens remain available under **Event Workspace**.
- Global model: admin/global areas such as Analytics, Settings, and Production Support are visually separated from event-scoped screens.
- Compatibility detail: older Sunday-shaped and standalone-event-shaped checklist storage still exists internally, but the visible product layer no longer presents that split as the IA.

### Verification

- `npx eslint` passed for the touched frontend files.
- `npm run build` passed. Vite still reports the existing large chunk warning.
- Local browser/Playwright checks passed for:
  - desktop Home / Events layout
  - desktop event picker
  - desktop quick-create modal
  - mobile Home
  - mobile Home → Event Overview drill-down
  - admin vs non-admin Home analytics visibility
- Confirmed checked flows do not show old visible labels such as `Special Event`, `Special Events`, `Selected Service`, `Service Data`, `Gameday`, or `Post-Service`.

### Next

- Make checklist/data compatibility paths fully event-native so internal code and storage no longer need to distinguish Sunday-shaped records from standalone event-shaped records.
- Revisit the Home system panel after real usage: it may want only status counts, or an admin-only operational summary, rather than extra shortcuts.

---

## 2026-04-25 (Session 15)

### Summary

Trust/reliability follow-up focused on ambiguous Sunday-level history and operational script safety. Sunday Ops now has a review artifact workflow for assigning or deleting old issues/evaluations, the known Sunday-level issue/evaluation rows were cleaned up, YouTube imports resolve `event_id` before writing, and risky historical scripts are guarded so they are harder to mistake for supported daily operations.

### Completed

- Added `scripts/review-session-assignments.js` to export Sunday-level issues/evaluations to CSV/JSON with date, detail, severity/feel, timestamps, candidate events, and high-confidence suggestions. Apply mode updates `event_id` only from a reviewed CSV, and delete mode removes reviewed rows left unassigned.
- Updated active issue/report paths so event views and event reports use `event_id` for issues/evaluations instead of silently mixing ambiguous Sunday-level rows into both services.
- Updated `scripts/fetch-youtube.js` to resolve the matching Sunday Ops event and write YouTube viewers by `event_id`; missing or ambiguous event matches now log clearly and skip writes.
- Updated `scripts/import-youtube-history.js` to preview resolved `event_id` values by default and require `--write --confirm-historical-import` for writes.
- Added hard guards to historical/retired scripts: `import-service-records.js`, `migrate-existing-ops-data.js`, `import-loudness-history.js`, `extract-checklist-runtimes.js`, `backfill-resi-to-service-records.js`, and `send-sunday-summary.js`.
- Updated `docs/operational-script-inventory.md` with the new review workflow, YouTube event-native status, historical guards, and remaining burn-down items.
- Added `artifacts/` to `.gitignore` for local CSV/debug/review outputs.
- Cleaned the reviewed Sunday-level issue/evaluation history from Supabase; final export confirmed 0 ambiguous rows remain.

### Notes

- After Alan reviewed the first artifact, 23 reviewed Sunday-level issue rows were deleted through the cleanup script and the final Sunday-level evaluation row was deleted directly in Supabase. A final export confirmed 0 Sunday-level issue/evaluation rows remain.
- Supabase migration dry-run could not be confirmed in this local session because the CLI did not have `SUPABASE_ACCESS_TOKEN`; no new migrations were added.

### Verification

- `npm run build` passed. Vite still reports the existing large chunk warning.
- Scoped ESLint passed with one existing warning in `src/App.tsx` about the initial-load `sessionToken` hook dependency.
- `node --check` passed for changed Node scripts.
- `deno check` passed for changed PCO edge functions.
- `git diff --check` passed.

---

## 2026-04-24 (Session 14)

### Summary

Trust and reliability session focused on making Sunday Ops tell the truth more explicitly. We moved the highest-value service data paths closer to an event-native model, retired the broken summary email surface, made PCO auth failures visible instead of empty, added importer observability for RESI and weather, inventoried operational scripts by trust status, and converted weather configuration to event-level ownership. Migrations `039`, `040`, and `041` were applied to the linked remote Supabase project.

### Completed

#### Event-native service data and analytics

- Added `supabase/migrations/039_event_native_service_records.sql`.
- Split legacy Sunday-shaped attendance, loudness, weather, runtime, and checklist data into event-scoped rows where the matching Sunday 9am/11am event exists.
- Backfilled `service_records.event_id` for unambiguous regular and special service rows.
- Replaced date/type uniqueness on `service_records` with event-level uniqueness where `event_id` is present, while keeping legacy-only uniqueness for unmigrated rows.
- Updated `analytics_records` to expose `event_id`, event name, event time, service type label, and original service record type.
- Updated `syncToServiceRecords` so writes target `event_id` first and use date/type only as a marked legacy fallback.
- Updated Analytics Explorer ordering to use actual event time for same-date rows.

#### Import observability and fallback paths

- Added `supabase/migrations/040_import_runs.sql`.
- Added `import_runs` tracking for RESI and weather imports with source, target date, status, parsed/written row counts, artifact path, error, and timestamps.
- Refactored RESI parsing and Supabase sync into `scripts/lib/resi-import.js`.
- Updated `scripts/fetch-resi.js` to save downloaded CSVs, save failure screenshots, record import status, and use the shared event-aware sync path.
- Updated `.github/workflows/sunday-analytics.yml` to upload RESI CSV/debug artifacts when present.
- Added manual RESI fallback script: `scripts/import-resi-csv.js --date YYYY-MM-DD --file path/to.csv`.

#### Summary email retired

- Removed summary email UI from Settings and Service Data reporting.
- Simplified reporting to manual event report export.
- Disabled `.github/workflows/summary-email.yml`; the workflow now only records that summary email is retired.
- Removed summary email deployment/mockup docs.
- Updated README language so report download/export is the supported workflow.

#### PCO auth/session trust

- Added shared PCO token refresh helper at `supabase/functions/_shared/pco-token.ts`.
- Updated `pco-plans`, `pco-plan-times`, `pco-plan-items`, and `pco-sync` to use shared refresh handling.
- Edge functions now return structured `code: "reauth_required"` errors when refresh fails or no refresh token exists.
- Frontend API helpers preserve structured error codes.
- Quick Create plan picker and Dashboard PCO schedule/run-of-show now show honest reauth states with a Planning Center sign-in action instead of looking like no data exists.

#### Event-level weather

- Added `supabase/migrations/041_event_native_weather_config.sql`.
- Added `weather_config.event_id`, event-level uniqueness, and a trigger that seeds new event weather config from legacy template config rows.
- Seeded existing events so every current event has its own weather config row.
- Updated Weather UI to read and save config by `event_id`.
- Updated `scripts/fetch-weather.js` to process due event configs, write event-scoped weather rows, sync to event-linked `service_records`, and record `import_runs`.
- Updated weather recovery scripts so they operate on event weather/event-linked service records instead of inferring by Sunday date.

#### Script inventory

- Added `docs/operational-script-inventory.md`.
- Classified scripts into production automation, manual fallback/recovery, historical one-shot imports, and retired code.
- Identified next burn-down order:
  - live-verify `scripts/fetch-youtube.js`
  - move retired/historical scripts out of the active path or add hard guards
  - rewrite any still-needed historical importers to resolve and preview `event_id`
  - revisit legacy issue/evaluation fallbacks after operator review

### Data Applied

- Applied remote migrations `039`, `040`, and `041`.
- Final `supabase db push --dry-run --yes` reported the remote database is up to date.
- Event weather config sanity check after `041`: 48 events, 48 event-owned weather config rows, 2 legacy template config rows, and 19 event weather rows.

### Verification

- `npm run build` passed. Vite still reports the existing large chunk warning.
- Scoped ESLint passed for changed frontend and edge-function files.
- `node --check` passed for changed RESI and weather scripts.
- `deno check` passed for changed PCO edge functions.
- `git diff --check` passed.
- Supabase migration dry-runs before and after pushes showed the expected pending migrations, then remote up to date.

### Notes

- Browser smoke tests were not run in this session.
- Older issue/evaluation rows remain intentionally unresolved because assigning Sunday-level history to 9am or 11am needs operator judgment.
- The existing untracked `.claude/` directory was left untouched.

---

## 2026-04-19 (Session 13)

### Summary

Two fixes this session. First, rebuilt `scripts/fetch-youtube.js` from scratch as a proper live relay that runs during the Sunday service window — the previous version used the `liveBroadcasts` API which only sees BFC-owned broadcasts, not the RESI-created streams. The new script uses `search.list` with `eventType=live` to find active RESI streams, polls concurrent viewers every 60 seconds, and writes to `service_records` when each stream ends. Second, found and fixed the root cause of missing service time, message time, and flip time data in the Analytics Data Explorer: all three `runtime_fields` rows had `analytics_key = null`, so the sync code in the Runtimes save path was silently skipping every field. Setting those keys in the database unblocks the sync going forward.

### Completed

#### YouTube live relay (`scripts/fetch-youtube.js`)

- **Full rewrite** — replaced the `liveBroadcasts.list`-based script (which only found 3 BFC-owned broadcasts) with a relay-style polling loop designed to run during the Sunday service window.
- **Stream detection**: polls `search.list` with `channelId + eventType=live` every 60 seconds. RESI-created streams are visible here while live even though they don't appear in `liveBroadcasts`.
- **Viewer tracking**: once a stream is found, fetches `videos.list?part=liveStreamingDetails` each cycle and tracks peak `concurrentViewers`.
- **Service type mapping** by actual start time (America/Chicago):
  - 7:45–8:45 AM → `special_8am` (Easter-style early service)
  - 8:45–10:15 AM → `regular_9am`
  - 10:15–12:30 PM → `regular_11am`
- **Write on end**: when `liveBroadcastContent` becomes `'none'`, writes `youtube_unique_viewers` to `service_records` (upsert — creates row if none exists).
- **Graceful flush**: `SIGINT`/`SIGTERM` handler writes peak viewers for any still-active streams before exit.
- **Service window guard**: exits cleanly with guidance if run outside the 7:30 AM–1:30 PM CT window (allows starting up to 30 minutes early).
- **Past-date fallback**: `--date` for a past Sunday prints a message explaining the limitation and points to `import-youtube-history.js`.
- **OAuth token caching**: access token is refreshed once per run and cached with expiry; automatically re-fetched if near-expiry during a long relay session.
- Supports `--dry-run` (polls and logs, no DB writes) and `--date YYYY-MM-DD`.

Usage:
```bash
node --env-file=.env.local scripts/fetch-youtube.js             # run on Sunday
node --env-file=.env.local scripts/fetch-youtube.js --dry-run   # test without writing
```

#### Runtime analytics sync fix (database)

- **Root cause**: `runtime_fields` rows for Service Runtime (id=3), Message Runtime (id=4), and Flip Time (id=8) all had `analytics_key = null`.
- The `save()` function in `Runtimes.tsx` checks `if (!f.analytics_key) continue` before building the `service_records` sync payload — so no timing data was ever reaching the Analytics Data Explorer.
- **Fix**: set `analytics_key` directly in the database:
  - id=3 → `service_run_time`
  - id=4 → `message_run_time`
  - id=8 → `stage_flip_time`
- Going forward, clicking Save in the Runtimes screen will correctly sync all three fields to `service_records`.

#### Identified follow-up data entry needed

- March 29: Message Runtime value in `runtime_values` is `-00:00:58` (typo — negative sign included). Needs correction in the Runtimes screen.
- April 5 and April 12: no runtime data in `runtime_values` at all — those saves did not complete. Values need to be entered.

### Verification

- Confirmed `runtime_fields.analytics_key` set correctly via SQL query.
- `fetch-youtube.js` not yet tested live (requires active Sunday streams). Dry-run flag available for testing the polling loop.

---

## 2026-04-18 (Session 12)

### Summary

Settings cleanup and UX improvements session. Removed three stale Settings sections (Planning Center Sync, Special Events, Sunday Focus Flip) that were superseded by other features. Added a **People & Access** section to Settings so admins can manage who has admin credentials and see login history without touching Supabase. Replaced the configurable Sunday Focus Flip with automatic midpoint-based session focus that works for every event type, not just Sundays. Moved the event delete action out of the sidebar and into the session picker modal where it's harder to hit accidentally — each row now shows a hover-reveal trash icon with a two-step "Are you sure?" confirmation. Finished with a historical weather backfill that filled in missing weather data for 244 `service_records` rows going back to December 2020.

### Completed

#### Settings cleanup (`src/screens/Settings.tsx`)

- Removed **Planning Center Sync** section (sync now happens automatically in the background on login).
- Removed **Special Events** section (special events are managed via the "New Event" modal in the sidebar).
- Removed **Sunday Focus Flip** card and all associated state, functions, and imports (`flipDay`, `flipHour`, `savingFlip`, `loadFlipConfig`, `getOperationalSundayDateString`).
- Removed `SettingsProps` interface and `onSessionsChange` parameter — Settings no longer needs sessions passed in.
- Updated `src/App.tsx` and `src/components/layout/Sidebar.tsx` call sites accordingly.

#### People & Access section (`src/screens/Settings.tsx`, `supabase/functions/user-admin/index.ts`, `src/lib/adminApi.ts`)

- New **People & Access** card in Settings lists every user who has ever logged into Sunday Ops with name, email, avatar, and last login date.
- Admins can toggle `is_admin` on/off for any user via a pill button; self-demotion is blocked with a server-side guard.
- New `user-admin` Supabase Edge Function:
  - `GET`: returns all users ordered by most recent login.
  - `PATCH`: updates `is_admin` for a given `user_id`; rejects requests where the acting admin would remove their own access.
  - Auth: verifies `x-session-token` header against `user_sessions` and confirms `is_admin = true`.
  - CORS: `GET, PATCH, OPTIONS` methods allowed; origin-checked against the same allowlist as other functions.
- Added `fetchAppUsers()` and `setUserAdmin()` helpers to `src/lib/adminApi.ts`.
- Added `AppUser` interface to `src/lib/adminApi.ts`.
- Fixed a CORS preflight bug: added explicit `Access-Control-Allow-Methods: GET, PATCH, OPTIONS` and `Content-Type: application/json` header on the GET fetch.
- Deployed `user-admin` edge function to project `jrvootvytlzrymwoufzu`.

#### Automatic session focus (`src/App.tsx`, `src/lib/supabase.ts`, `src/lib/churchTime.ts`)

- Replaced the configurable Sunday Focus Flip with a pure `getActiveFocusSession(sessions, now)` function.
- Logic: finds the last event that has started and the next one coming up; if now is past the midpoint between the last event's end (approximated as 6 PM) and the next event's start time, it focuses on the next event; otherwise it stays on the last one.
- Works for all session types — Sunday services, special events, mid-week services — with no configuration required.
- Removed `loadFlipConfig()` from `src/lib/supabase.ts`.
- Renamed `getOperationalSundayDateString` → `getUpcomingSundayDateString` in `src/lib/churchTime.ts`; updated `getOrCreateTodayEvents` to use it (this function is now data-integrity only, not focus selection).

#### Delete event UX: sidebar → session picker (`src/components/layout/SessionPicker.tsx`, `src/components/layout/Sidebar.tsx`)

- Removed the "Delete Current Event" button, `deletingEvent`/`deleteError` state, and `handleDeleteCurrentEvent` from the sidebar.
- Rewrote `SessionPicker` to support per-row delete:
  - New props: `isAdmin?: boolean`, `onDelete?: (sessionId: string) => Promise<void>`.
  - New state: `confirmingId`, `deletingId`, `deleteError`.
  - `DeleteBtn` inner component: hidden by default (`opacity-0`), visible on `group-hover:opacity-100`; first click shows "Are you sure?" (red); mouse-leave resets to trash icon; second click executes the delete with a spinner.
  - `SundayRow`, `SpecialRow`, and search result rows refactored from `<button>` to `<div className="group …">` to support the side-by-side select/delete layout.
  - Error shown in a footer bar at the bottom of the modal.
  - `canDelete` guard: delete only available when `isAdmin`, `onDelete` is provided, and more than one session exists.
- Sidebar passes `isAdmin`, and an `onDelete` callback to `SessionPicker`; on success the callback refreshes sessions and navigates to the nearest surviving session.

#### Historical weather backfill (`scripts/backfill-weather.js`, `scripts/backfill-service-records-weather.js`, `scripts/sync-weather-to-service-records.js`)

- Identified that the data explorer reads `weather_temp_f` / `weather_condition` from `service_records` (via the `analytics_records` view), not from the `weather` table.
- `scripts/backfill-weather.js`: fills in missing `weather` table rows for events/sundays by querying Open-Meteo's archive API.
- `scripts/backfill-service-records-weather.js`: the comprehensive fix — queries all `service_records` rows with `weather_temp_f IS NULL`, collects unique dates, fetches historical 9am weather from the Open-Meteo archive API, and updates `service_records` directly. Skips invalid dates (e.g. year-200 typo).
- `scripts/sync-weather-to-service-records.js`: utility that copies weather data from the `weather` table into matching `service_records` rows for records that do have a `weather` table entry.
- Result: **244 service_records rows updated** covering December 2020 through April 2026. 1 row skipped (invalid `0200-04-17` date typo in legacy data).

### Verification

- `npx tsc --noEmit` passed clean after all changes.
- `supabase functions deploy user-admin` completed successfully.
- People & Access toggle confirmed working after CORS fix.
- Session picker delete confirmed: hover reveals trash icon, first click → "Are you sure?", mouse-leave resets, second click → delete with spinner → modal closes.
- Weather data visible in Data Explorer for all backfilled dates.

---

## 2026-04-18 (Session 11)

### Summary

This session finished the shift from old Sunday-shell reporting to unified event/service reporting. Automated summary emails now send one report per active event/service, manual report export now uses a single event picker, and the printable report template describes one selected event instead of a fixed 9am/11am Sunday rollup. We also added protected admin event deletion, moved that delete action into the desktop session picker, locked down direct public deletes on `events`, repaired remote migration history for already-applied migrations `030` through `036`, and applied migrations `037` and `038`.

### Completed

- Added guarded admin event deletion to the desktop session picker in `src/components/layout/SessionPicker.tsx`, wired from `src/components/layout/Sidebar.tsx`.
- Added `deleteEventAsAdmin()` to `src/lib/adminApi.ts`.
- Added `supabase/functions/event-admin/index.ts`:
  - Verifies the `x-session-token` against `user_sessions`.
  - Confirms the associated user has `is_admin = true`.
  - Deletes the target unified `events` row only after admin verification.
  - Removes event-scoped issue photo storage objects from the `issue-photos` bucket.
  - Removes event-scoped production document storage objects from the `production-docs` bucket.
  - Deletes the legacy `special_events` bridge row when the event has `legacy_special_event_id`.
- Added `supabase/migrations/037_admin_only_event_deletes.sql`:
  - Replaces the broad `public_all_events` policy with explicit read/insert/update policies.
  - Revokes `delete` on `public.events` from `anon` and `authenticated`.
  - Leaves delete capability available to `service_role` for the protected Edge Function path.
- Deployed the `event-admin` Supabase Edge Function to project `jrvootvytlzrymwoufzu`.
- Verified the remote migration history was missing `030` through `036`, then checked live schema/API behavior before repairing history:
  - `event_checklist_items` and `event_checklist_completions` already referenced unified `events.id` values.
  - `runtime_fields.analytics_key` was selectable.
  - `production_docs` existed and was selectable.
  - Summary email tables were accessible with `service_role`.
- Repaired the remote Supabase migration history for `030` through `036` as applied.
- Dry-ran `supabase db push` and confirmed only `037_admin_only_event_deletes.sql` remained pending.
- Applied migration `037` to the remote database.
- Updated the README to document admin-only event deletion, the `event-admin` function, and migration `037`.
- Corrected the README migration list entry for migration `030`.
- Reworked the Sunday summary email sender to send one report per `events.id` instead of one combined report per `sundays.id`.
- Added `supabase/migrations/038_event_scoped_summary_email_runs.sql` so `report_email_runs` can track idempotency per event/service.
- Updated the email report data loader for event-native checklist completions, attendance, runtimes, loudness, weather, issues, and multiple outcome-based evaluations.
- Added sender validation flags: `--dry-run`, `--date`, `--event-id`, `--to`, and `--include-empty`.
- Updated Issue Log writes to use the active unified event id going forward, while still reading legacy Sunday-scoped rows for transition history.
- Updated summary email deployment docs for the per-event methodology.
- Replaced the two old Settings PDF export controls ("most recent Sunday" and "previous Sunday") with one **Export a Report** picker that targets any unified event/service.
- Added event-native report export loading for checklist completions, attendance, runtimes, weather, issues, and evaluations, with legacy Sunday fallback for older records.
- Updated the printable report template from a fixed 9am/11am Sunday rollup to a single selected event/service report.
- Updated README feature notes to describe event-based report export, per-event summary email behavior, and session-picker event deletion.

### Verification

- `npm run build` passed.
- Focused ESLint for changed frontend files passed.
- `supabase functions deploy event-admin` completed successfully.
- `supabase migration list` now shows local and remote history aligned through `037`.
- A no-op anon delete probe against `events` now returns `permission denied for table events`.
- `supabase db push --dry-run` showed only migration `038`, then `supabase db push` applied it successfully.
- A second `supabase db push --dry-run` reported the remote database is up to date.
- `node scripts/send-sunday-summary.js --dry-run --now --date 2026-04-12` generated two event-scoped reports (9am and 11am) without sending mail.
- `node --check scripts/send-sunday-summary.js` passed.
- `npm run build` passed after the summary email changes.
- Focused ESLint for `src/App.tsx`, `src/screens/IssueLog.tsx`, and `scripts/send-sunday-summary.js` passed with one existing `react-hooks/exhaustive-deps` warning in `src/App.tsx`.
- `npm run build` passed after the report export changes.
- Focused ESLint for `src/screens/Settings.tsx`, `src/lib/reportData.ts`, and `src/lib/generateReportHtml.ts` passed.

### Notes

- The existing untracked `.claude/` directory was left untouched.
- Full `npm run lint` still reports pre-existing issues in repo files and `.claude` worktrees; this session verified the changed files directly instead.

---

## 2026-04-17 (Session 10)

### Summary

Cleaned up event backlogs created by earlier auto-generation behavior and tightened the sync path so Planning Center no longer creates new Sunday Ops events. The remaining unified event list now starts with March 2026 services and stops before May 2026; future services and special events are expected to be created manually through the **New Event** workflow, with optional PCO linking.

### Completed

- Deleted 715 unified `events` rows dated May 1, 2026 or later from Supabase after saving a local JSON backup.
- Deleted 282 unified `events` rows dated before March 1, 2026 from Supabase after saving a local JSON backup.
- Deleted 10 duplicate unified `events` rows for the April 22, 2026 "ARMM Breakfast - ATRIUM" PCO plan after saving a local JSON backup.
- Deleted 11 additional unneeded special-event rows from April 2026 after saving a local JSON backup: WA Spring Party, Special Events · April 13, all 7 Jadean Murray funeral duplicates, Test Event Sprint 3, and Spring Tea.
- Deleted 3 final unneeded special-event rows from April 2026 after saving a local JSON backup: Senior Supper, Special Events · April 17, and Robinson Missionary Chapter.
- Updated `pco-sync` so special events are update-only: linked events can still refresh name/date from PCO, but unmatched PCO special plans are skipped instead of inserted.
- Preserved manually-entered special-event times during sync when the PCO sync path has no event time to apply.
- Updated the README to describe PCO sync as fully manual-event based.
- Fixed the session picker Sunday service ordering so upcoming dates list 9am before 11am while past dates keep reverse-chronological ordering.
- Deployed the updated `pco-sync` Supabase Edge Function.

### Verification

- `deno check supabase/functions/pco-sync/index.ts` passed.
- `deno lint supabase/functions/pco-sync/index.ts` passed.
- `npm run build` passed.
- Verified Supabase has 0 unified `events` rows on or after May 1, 2026 after cleanup.
- Verified Supabase has 0 unified `events` rows before March 1, 2026 after cleanup.
- Verified historical `analytics_records` / `service_records` rows before March 1, 2026 remain intact.

---

## 2026-04-17 (Session 9)

### Summary

Production Docs refinement session. The tab introduced in Session 8 was reshaped from a single scrollable page into a horizontal pill tab bar (Stage Plot / Input List / Run Sheets / Other), matching the Service Data tab pattern. The PDF viewer was made full-width by removing the `max-w-3xl` container constraint, and its height was increased to `calc(100vh - 190px)` so stage plots and run sheets fill the available screen real estate. Storage PDFs now load with `#toolbar=1&zoom=page-fit` in the URL so the browser's native viewer auto-fits the page — fixing the "can't zoom out far enough" complaint on the stage plot. On mobile, an initial solution using an open-in-new-tab button was replaced after user feedback: storage PDFs are now routed through Google Docs Viewer (which renders them as HTML) so they display inline within Sunday Ops with full pinch-to-zoom support. Google Sheets embeds continue to use `htmlview` on both platforms. Production Docs was also moved to appear before Gameday Checklist in both the desktop sidebar and the mobile bottom nav. The README was updated to document the new feature, the `production-docs` storage bucket setup, the Drive sync workflow, and the `034` migration. A stale env var name in `docs-sync.yml` was corrected.

### Completed

#### Production Docs tab bar (`src/screens/ProductionDocs.tsx`)

- Replaced the four stacked sections with a **horizontal pill tab bar** — Stage Plot, Input List, Run Sheets, Other — using the same `bg-gray-100` pill and `bg-white shadow-sm` active tab styling as Service Data.
- Count badge on each tab shows how many docs are attached; badge color shifts to `bg-blue-100 text-blue-700` on the active tab.
- Only the active tab's docs are shown below the bar; switching tabs is instant (no network call).
- First doc in the active tab auto-expands on load so the document is immediately visible.
- "Add Document" modal pre-fills its type selector to the currently active tab.
- When a new doc is added, the active tab jumps to that doc's type.
- Empty state includes a hint: "Drive sync runs hourly · admins can add files manually above".

#### PDF viewer size and zoom (`src/screens/ProductionDocs.tsx`)

- Removed the `max-w-3xl mx-auto` outer wrapper — the viewer now fills the full content area (screen width minus the 260px sidebar on desktop).
- Iframe height changed from a fixed `520px` / `620px` to `calc(100vh - 190px)`, giving a tall, near-full-screen viewer on all desktop sizes.
- Storage PDF URLs get `#toolbar=1&zoom=page-fit` appended so the browser's built-in PDF viewer auto-fits the page on initial load. Fixes the "can't zoom out far enough on the stage plot" issue.

#### Mobile inline PDF viewing with pinch-to-zoom (`src/screens/ProductionDocs.tsx`)

- Initial implementation used an "Open PDF / Open in Drive" button on mobile. Replaced after user feedback — the goal is inline viewing within the app.
- Storage PDFs on mobile are now routed through `https://docs.google.com/viewer?url=…&embedded=true`, which renders the PDF as HTML inside the iframe. This gives proper pinch-to-zoom within Sunday Ops on iOS and Android.
- Desktop continues to use the native browser PDF viewer (unchanged).
- Google Sheets `htmlview` embeds are used as-is on both platforms.
- Mobile detection uses `window.innerWidth < 768` at render time — no media query listener needed.

#### Navigation reorder (`src/components/layout/Sidebar.tsx`, `src/components/layout/MobileTabs.tsx`)

- Production Docs moved to appear immediately before Gameday Checklist in both the desktop sidebar nav and the mobile bottom pill nav.
- Mobile tab order is now: Docs · Checklist · Issues · Service · Eval.

#### README and docs updates

- Production Docs added to the "Current Scope" feature list.
- Migration `034_production_docs.sql` added to the migrations list.
- New `### production-docs bucket` section in "Supabase Storage" with bucket setup SQL and Drive sync configuration instructions (service account access, folder ID, filename convention).
- `docs-sync.yml` added to the "GitHub Workflows" list.
- Fixed stale env var name in `docs-sync.yml` comment: `DRIVE_SUNDAY_MORNINGS_FOLDER_ID` → `DRIVE_PRODUCTION_DOCS_FOLDER_ID`.

### Verification

- `npx tsc --noEmit` passed clean after each PR.
- Commits merged:
  - `4124fe5` Refine Production Docs tab layout and viewer
  - `fced79e` Use Google Docs Viewer for PDFs on mobile for inline pinch-to-zoom

---

## 2026-04-13 (Session 8)

### Summary

Mobile and dashboard polish session. The mobile bottom navigation bar was redesigned from a flat full-width white tab bar into a floating dark pill that hovers above the bottom of the screen. The dashboard received two major additions: a PCO Run of Show card pulled directly from the linked Planning Center plan, and a full layout restructure that puts a compact progress strip across the top (dial, overall bar, and all five role bars in one row), then places Today's Schedule and the Run of Show side by side below it. The edge function powering the ROS was extended to fetch plan times in parallel with items and compute a cumulative start time for every item so each row shows its clock time alongside its type, title, description, key, and duration. A bug where checklist completion counts exceeded 100% (due to duplicate `item_id` rows when multiple operators sign off the same item) was also fixed.

### Completed

#### Mobile bottom nav redesign (`src/components/layout/MobileTabs.tsx`)

- Replaced the full-width white border tab bar with a **floating dark pill**.
- Pill is 80% of screen width, centered, `rounded-full`, `background: #1c1c1e`, with a drop shadow.
- Active tab: white icon + white label + small `bg-blue-500` dot below the label.
- Inactive tabs: `text-gray-500` icon and label; invisible dot spacer keeps row height stable.
- Red pulse badge on Issues tab preserved.
- Outer wrapper is a full-width white `div` that provides the background the pill floats over; safe-area-inset-bottom handled on the wrapper.
- Main content `paddingBottom` bumped from `72px` to `80px` to clear the taller pill.

#### PCO Run of Show (`supabase/functions/pco-plan-items/`, `src/lib/adminApi.ts`, `src/screens/Dashboard.tsx`)

- **New edge function** `pco-plan-items`:
  - `POST { event_id }` with `x-session-token`, same auth + token-refresh pattern as other PCO functions.
  - Fetches `/plans/{id}/items` and `/plans/{id}/plan_times` from PCO in parallel.
  - Locates the service start anchor from plan_times (prefers `time_type = "service"`).
  - Computes `computed_starts_at` for every item: pre-service items are walked backwards from service start; service and post-service items walk forward using cumulative `length` durations.
  - Returns `id`, `sequence`, `title`, `item_type`, `length`, `description`, `service_position`, `key_name`, `computed_starts_at`.
  - Deployed to the linked Supabase project.

- **`fetchPcoPlanItems()`** added to `src/lib/adminApi.ts`.

- **`RunOfShow` component** in `Dashboard.tsx`:
  - Shows time column (formatted in church timezone) when any item has a computed time.
  - Type icon: music note (song), film (media), type (header), layers (other).
  - Title + `description` as a subtitle line when present.
  - Song key badge and `m:ss` duration on the right.
  - Section headers rendered as gray divider rows with all-caps label.
  - Scrollable, `maxHeight: 480px`.
  - PCO badge and total runtime label in card header.
  - Only rendered when the active event has a linked PCO plan.

#### Dashboard layout restructure (`src/screens/Dashboard.tsx`)

- **Progress strip** — full-width card across the top:
  - Small dial (48px), fixed-width overall bar (`w-48`), vertical divider, then five role bars in `grid-cols-5` filling the remaining space.
  - Role bars hidden on mobile (already shown in dedicated section below on mobile — now removed on desktop).
  - All bar widths capped at `Math.min(pct, 100)` to prevent overflow when completion count temporarily exceeds item count.
  - SVG ring also capped at 100%.

- **Schedule + ROS row** — `md:grid-cols-4` grid:
  - Today's Schedule: `col-span-1` (25%) when ROS is present, `col-span-4` when not.
  - Run of Show: `col-span-3` (75%).
  - Stacks vertically on mobile.

- **Role Progress section removed** from below the grid — role bars now live exclusively in the top strip on desktop.

#### Bug fix: checklist completion count inflation (`src/screens/Dashboard.tsx`)

- `completedIds` was storing one entry per completion row. Multiple operators signing off the same item created duplicate `item_id` values, inflating `done` and pushing the percentage over 100%.
- Fixed by deduplicating with `[...new Set(...)]` before setting state.

### Verification

- `npm run build` passed.
- `pco-plan-items` deployed and verified on Supabase.
- Commits pushed:
  - `dcd1f51 Redesign mobile bottom nav as floating pill`
  - `25399b2 Add PCO Run of Show to dashboard`
  - `d11a24d Restructure dashboard layout`
  - `c5bf17e Compact progress strip at top of dashboard`
  - `b9be53c Fix inflated checklist completion count`
  - `d7a9d91 Fix progress strip overflow and remove duplicate role section`
  - `b30bd1b Add computed times and descriptions to ROS`

---

## 2026-04-12 (Session 7)

### Summary

Cleaned up several production-ops workflows after the manual event model landed. Runtime field management now happens directly in the real runtime list instead of a separate admin-only section. Service Data tabs now provide recent historical context for the active service type. The PCO plan picker sorts plans in ascending date order. The dashboard "Today's Schedule" now pulls event-specific times from the linked Planning Center plan via a new `pco-plan-times` edge function, with the previous static schedule retained as a fallback. A PCO token expiry bug was also fixed: Sunday Ops sessions can outlive PCO access tokens, so all PCO-facing edge functions now refresh expired access tokens with the stored refresh token before calling Planning Center. The new and updated functions were deployed, verified against the linked Supabase project, committed, and pushed.

### Completed

#### Runtime admin cleanup

- **Inline runtime admin controls** (`src/screens/ServiceData/Runtimes.tsx`):
  - Removed the separate bottom admin management section.
  - Admins now reorder by dragging the actual runtime row in the main list.
  - Admins edit the actual runtime row with a pencil button.
  - The old "Add field" action is now **Add Runtime** and inserts into the main list.

- **Runtime modal simplification** (`src/components/admin/RuntimeFieldModal.tsx`):
  - Removed display-order editing from the modal; ordering is now controlled by drag-and-drop in the list.

#### Service Data history

- **Shared history helpers** (`src/screens/ServiceData/history.tsx`, `src/screens/ServiceData/historyData.ts`):
  - Added reusable UI/data helpers for recent service history.

- **Attendance, Runtimes, Weather, Loudness**:
  - Attendance, Runtimes, and Weather now include recent historical data for roughly the past 10 Sundays for the active service type.
  - Loudness history was already present, but now filters consistently to the active service type and caps visible history at 10 entries.

#### PCO plan picker

- **Plan ordering** (`src/components/layout/QuickCreateModal.tsx`):
  - PCO plans in the picker now sort ascending by event date, which feels more natural when selecting an upcoming or recent plan.

#### Dashboard PCO schedule

- **Dashboard schedule rendering** (`src/screens/Dashboard.tsx`):
  - "Today's Schedule" now fetches the active event's linked PCO plan times and renders those times in the configured church timezone.
  - Schedule row status now respects the selected event date so past/future event dashboards do not light up based only on the current clock.
  - A small `PCO` badge appears when the displayed schedule came from Planning Center.
  - The original hardcoded schedule remains as a fallback for unlinked events or failed PCO calls.

- **Frontend API helper** (`src/lib/adminApi.ts`):
  - Added `fetchPcoPlanTimes()` for calling the new protected `pco-plan-times` function with the current session token.

- **New edge function** (`supabase/functions/pco-plan-times/index.ts`):
  - Added protected `POST { event_id }` endpoint.
  - Looks up the active event, its `pco_plan_id`, and the service type's `pco_service_type_id`.
  - Fetches the linked plan's PCO `plan_times`, filters them to the event date in the configured church timezone, and returns them sorted by `starts_at`.
  - Deployed to the linked Supabase project.

#### PCO token refresh and error handling

- **Token refresh** (`supabase/functions/pco-plans/index.ts`, `supabase/functions/pco-plan-times/index.ts`, `supabase/functions/pco-sync/index.ts`):
  - All PCO-facing edge functions now select `pco_refresh_token` and `pco_token_expires_at`.
  - If the PCO access token is expired or near expiry, the function refreshes it with Planning Center and saves the new token metadata back to `user_sessions`.
  - This fixes the "plan picker shows no plans" and "dashboard keeps showing the hardcoded schedule" symptoms that happened when the Sunday Ops session was still valid but the PCO token had expired.

- **Plan fetch errors** (`supabase/functions/pco-plans/index.ts`):
  - If every PCO fetch fails for a service type, the function now returns an error instead of silently returning an empty plan group.

#### Repo hygiene

- **Supabase temp state** (`.gitignore`):
  - Added `supabase/.temp/` so local Supabase CLI state such as project ref and local version files does not appear in Git.

### Verification

- `npm run build` passed.
- Focused frontend lint for the touched dashboard/API files passed.
- `deno check` passed for `pco-plans`, `pco-plan-times`, and `pco-sync`.
- `deno lint` passed for the touched PCO edge functions.
- Deployed and smoke-tested `pco-plans`, `pco-plan-times`, and `pco-sync` on Supabase.
- Verified `pco-plans` returned plans for all service types and `pco-plan-times` returned real schedule items for linked April 12 services.
- Pushed commits:
  - `a849275 Refine runtime admin controls`
  - `75a7479 Add service data history and sort PCO plans`
  - `df9490d Ignore Supabase temp state`
  - `512e23d Populate dashboard schedule from PCO`
  - `da16289 Refresh PCO tokens in edge functions`

---

## 2026-04-12 (Session 6)

### Summary

Architectural shift to **fully manual event creation**. All events and services are now created in Sunday Ops by hand rather than auto-generated by PCO sync. The "New Event" modal was overhauled to support all service types (9am, 11am, Special) and includes an optional PCO plan picker so any Sunday Ops event can be linked to a Planning Center plan — including linking multiple events to the same PCO plan (solving the Easter multi-service problem). The uniqueness constraint that prevented two 9am or 11am services on the same date was dropped. A new `pco-plans` edge function powers the plan picker. Attendance and runtime data were also confirmed to be syncing correctly to `service_records` via the shared `syncToServiceRecords` utility. A series of bugs were fixed along the way: the nightly weather import (PostgREST partial index conflict), the summary email (missing `service_role` grants), the "Auto-captured" label on manual runtime entries, and the Data Explorer not showing attendance or runtime data. The Data Explorer was also redesigned from a 4-tab layout into a single unified filterable table.

### Completed

#### Data sync fixes

- **`syncToServiceRecords` shared utility** (`src/lib/serviceRecords.ts`):
  - New shared function replacing three separate inline sync implementations.
  - Handles all service types: `sunday-9am` → `regular_9am`, `sunday-11am` → `regular_11am`, `special` → `special`.
  - Special events matched on `(service_date, service_label)`; regular services on `(service_date, service_type)`.
  - Imported and called in `Attendance.tsx`, `Runtimes.tsx`, and `LoudnessLog.tsx`.

- **Attendance sync** (`src/screens/ServiceData/Attendance.tsx`):
  - Was writing to `attendance` table only; now also calls `syncToServiceRecords` so data appears in `service_records` and the Data Explorer.

- **Runtimes sync** (`src/screens/ServiceData/Runtimes.tsx`):
  - Added `analytics_key` field support on runtime fields (`service_run_time`, `message_run_time`, `stage_flip_time`).
  - After save, builds analytics field map from tagged fields and syncs to `service_records`.
  - Fixed "Auto-captured" label showing on manually-entered values → now shows "Saved at".

- **Runtime fields schema** (`supabase/migrations/032_runtime_fields_analytics_key.sql`):
  - Added `analytics_key text check (analytics_key in ('service_run_time', 'message_run_time', 'stage_flip_time'))` column.

#### Infrastructure fixes

- **Weather import** (`scripts/fetch-weather.js`):
  - `upsert` with `onConflict: 'sunday_id'` was failing because migration 016 replaced the unique constraint with a partial index that PostgREST can't use for conflict resolution.
  - Fixed by switching to explicit update-or-insert pattern.

- **Summary email** (`supabase/migrations/031_email_tables_service_role_grant.sql`):
  - `report_email_settings`, `report_email_recipients`, `report_email_runs` had RLS enabled but `service_role` was never granted.
  - Fixed with explicit `GRANT ALL … TO service_role` migration.

#### Data Explorer redesign (`src/screens/Analytics/Explorer.tsx`)

- Replaced 4-tab layout (9am / 11am / Combined / Special) with a single unified filterable table.
- Filter bar: Service type (All / 9am / 11am / Special), Year, sort column, sort direction.
- 16 columns including a Service column with colored dot badge.
- Client-side filtering and sorting; nulls sort to the bottom.

#### Mobile navigation (`src/components/layout/SiteHeader.tsx`)

- Added session nav strip to the site header (visible on mobile where the sidebar is hidden).
- Prev/next chevrons step through all sessions.
- Date label button opens a SessionPicker modal.

#### Service label redesign

- Removed service type pills from sidebar and header.
- Sessions now display as `Apr 12 · 9am` (date + time in one label) instead of separate date + pill.
- Sidebar and header both use the same `displayLabel` derivation.

#### Checklist improvements

- **Removed Service selector from item edit form** (`src/components/admin/ItemFormModal.tsx`): the dropdown that let admins accidentally move items between services was removed. Service assignment is now preserved from the item's existing value.
- **Save as Template** (`src/screens/Checklist.tsx`): added button in edit mode that saves the current checklist as a new `event_templates` record, pre-filling the template name from the service type name.

#### Manual event creation model

- **Migration 033** (`supabase/migrations/033_drop_sunday_uniqueness.sql`):
  - Dropped `events_9am_date_unique` and `events_11am_date_unique` partial indexes.
  - Multiple 9am or 11am services can now exist on the same date (Easter, extra traditional services, etc.).

- **`createEvent()` function** (`src/lib/supabase.ts`):
  - New unified function replacing `createSpecialEvent()`.
  - Accepts any service type slug.
  - For special events: also creates legacy `special_events` row and seeds `event_checklist_items` from template.
  - For Sunday services: creates only the `events` row (no legacy row needed for new events).
  - Supports optional `pco_plan_id` linkage.

- **PCO sync updated** (`supabase/functions/pco-sync/index.ts`):
  - Sunday services: now only **updates** existing events (stamps `pco_plan_id` and refreshes name). No longer auto-creates new Sunday events.
  - Special events: still auto-creates when a PCO plan with a title is found.

- **`pco-plans` edge function** (`supabase/functions/pco-plans/index.ts`):
  - New function that returns recent + upcoming PCO plans grouped by service type.
  - Makes two calls per service type: `filter=future` for upcoming, `order=-sort_date` (no filter) for recent.
  - Called by the plan picker in the creation form.

- **`fetchPcoPlans()` helper** (`src/lib/adminApi.ts`):
  - New client-side helper that calls the `pco-plans` edge function with the current session token.

- **QuickCreateModal rewrite** (`src/components/layout/QuickCreateModal.tsx`):
  - Service Type selector (Sunday 9am / Sunday 11am / Special Event).
  - Name field: optional for Sunday services (defaults to service type name), required for specials.
  - Date pre-fills to next Sunday for 9am/11am; time pre-fills to 09:00/11:00 based on type.
  - **PCO Plan link button** opens `PcoPlanPicker` inline modal:
    - Service type tabs (9am / 11am / Special) — pre-selected to match outer form selection.
    - Search bar filters by date or title within the active tab.
    - On Special tab: event title is the primary line, date is secondary.
    - Selecting a plan stamps `pco_plan_id` and auto-fills name if empty.
  - Checklist Template dropdown (special events only).
  - Notes field.

- **Sidebar** (`src/components/layout/Sidebar.tsx`):
  - Passes `sessionToken` to `QuickCreateModal` so the plan picker can authenticate.
  - Button tooltip updated from "Create new special event" to "Create new event or service".

### Notes

- PCO OAuth tokens expire after approximately 2 hours. Session 7 added token auto-refresh to the PCO-facing edge functions so the plan picker and PCO schedule fetch can continue across a longer Sunday Ops session.
- After dropping the uniqueness constraint, the `events` table has no duplicate prevention for Sunday services — the team is responsible for not creating duplicate sessions for the same date and time.
- Previously auto-created Sunday events (from PCO sync runs before this session) remain in the database and are unaffected.

---

## 2026-04-11 (Session 5)

### Summary

Completed a five-sprint rebuild that brings the app to full alignment with the unified events model introduced in Session 4. Sprints 1–3 wired up PCO OAuth auth, the new `events`/`service_types` tables, and the PCO calendar sync edge function. Sprint 4 unified the Sunday and Event checklists into a single component, added a TemplateManager admin UI, and wired template seeding into the QuickCreate flow. Sprint 5 updated the Analytics screens to speak the new slug format through an `analytics_records` view. A follow-on fix corrected a long-standing schema bug where `event_id` FKs on all operational tables still pointed to `special_events(id)` instead of `events(id)`.

### Completed

#### Sprint 1 — Auth Foundation

- **PCO OAuth** (`supabase/migrations/015_pco_auth.sql`):
  - `user_sessions` table storing PCO access/refresh tokens, expiry, and a server-generated session token.
  - Session token is passed as `x-session-token` header to edge functions.

#### Sprint 2 — Unified Events Model

- **`service_types` table** (`supabase/migrations/017_service_types_and_events.sql`):
  - Three seed rows: `sunday-9am`, `sunday-11am`, `special`.
  - `pco_service_type_id` column for PCO linkage.

- **`events` table** (same migration):
  - One row per service instance — replaces the split between `sundays` and `special_events` in the navigation layer.
  - `legacy_sunday_id` and `legacy_special_event_id` bridge columns keep data tables working without a destructive migration.
  - Seeded from existing `sundays` and `special_events` rows.

- **Supporting migrations**:
  - `018_events_unique_constraint.sql` — unique constraint on `(service_type_id, event_date)`.
  - `019_grant_events_permissions.sql` — anon/authenticated grants on `events`.
  - `020_runtime_fields_service_scope.sql` — scopes runtime fields to service types.
  - `021_checklist_event_native.sql` — native event support for checklist tables.
  - `022_checklist_completions_nullable_sunday.sql` — allows null `sunday_id` on completions.
  - `024–026` — service_role grants on `service_types`, `events`, `app_config`.
  - `027_fix_events_unique_constraint.sql` — constraint correction.

- **`src/lib/supabase.ts`** — new helpers: `loadAllSessions()`, `getEventById()`, `getFirstEventForDate()`, `getEventsForDate()`, `getOrCreateTodayEvents()`.

#### Sprint 3 — Event Management UI

- **PCO sync edge function** (`supabase/functions/pco-sync/index.ts`, `supabase/migrations/023_pco_sync.sql`):
  - Pulls upcoming service plans from Planning Center for all service types with a `pco_service_type_id`.
  - Upserts into `events`: matches on `pco_plan_id`, then falls back to `(service_type_id, event_date)` for Sunday services; special events matched on `pco_plan_id` only.
  - Derives event name from PCO plan title → series title → formatted service type + date.
  - Records `pco_last_synced` timestamp in `app_config`.
  - Called automatically after login and manually from Settings → "Sync Now".

- **SessionPicker** — unified sidebar navigation replaces the old Sunday-only date stepper; steps through all sessions (Sunday and special) in chronological order.

- **QuickCreateModal** — create special events inline from the sidebar; template dropdown pre-populates when templates exist.

#### Sprint 4 — Checklist Rebuild

- **Unified `Checklist.tsx`** (`src/screens/Checklist.tsx`) — full rewrite replacing the separate `Checklist.tsx` (Sunday) and `EventChecklist.tsx` (special events):
  - `isEvent = sessionType === 'event'` drives all branching: data source, form type, role filter visibility, subscription table.
  - Unified `Row` interface normalises both `checklist_items` (has `task`/`role`/`note`) and `event_checklist_items` (has `label`/`item_notes`) for shared rendering.
  - `SortableRow` with optional role badge; DnD reorder via `reorderSection<T>` generic helper.
  - Event mode uses `eventId` (= `special_events.id` via `legacySpecialEventId`), NOT `activeEventId` (= `events.id`).
  - `EventItemFormModal` for adding/editing event checklist items.
  - Real-time subscriptions branch on `isEvent`.

- **`TemplateManager`** (`src/components/admin/TemplateManager.tsx`) — new admin component:
  - Three subcomponents: `TemplateList`, `TemplateEditor`, `TemplateItemFormModal`.
  - Full CRUD on `event_templates` and `event_template_items`.
  - Item count displayed per template via embedded query.

- **Settings** (`src/screens/Settings.tsx`) — added "Checklist Templates" section rendering `<TemplateManager />`.

- **QuickCreateModal template seeding** (`src/components/layout/QuickCreateModal.tsx`):
  - Loads templates on mount; shows a template dropdown when templates exist.
  - Passes `templateId` to `createSpecialEvent`.

- **`createSpecialEvent` template seeding** (`src/lib/supabase.ts`):
  - When `templateId` is supplied: stamps `special_events.template_id`, loads `event_template_items`, and bulk-inserts `event_checklist_items` with `source_template_item_id` linkage.

- **`App.tsx`** — simplified checklist routing from dual `<Checklist>` / `<EventChecklist>` branches to a single `{screen === 'checklist' && <Checklist />}`.

#### Sprint 5 — Analytics Rebuild

- **`analytics_records` view** (`supabase/migrations/028_analytics_records_view.sql`):
  - Thin view over `service_records` that remaps legacy `service_type` enum values (`regular_9am` → `sunday-9am`, `regular_11am` → `sunday-11am`) to the new slug format.
  - Analytics screens query this view so they speak the same language as the rest of the events model. `service_records` remains the authoritative analytics store.

- **`Dashboard.tsx`** (`src/screens/Analytics/Dashboard.tsx`):
  - Queries `analytics_records` instead of `service_records`.
  - All `service_type` string comparisons updated to slug format (`sunday-9am`, `sunday-11am`).
  - `GOAL_LAeq` object keys updated (bracket notation required for hyphenated keys).

- **`Explorer.tsx`** (`src/screens/Analytics/Explorer.tsx`):
  - Same table and slug updates as Dashboard.
  - Fixed dot-notation JS syntax error introduced by the slug rename (`GOAL_LAeq['sunday-9am']`).

#### Follow-on: event_id FK fix

- **`029_fix_event_id_fk_to_events.sql`**:
  - `event_id` columns on `attendance`, `loudness`, `weather`, `runtime_values`, `issues`, `evaluations`, and `service_records` were added in migration 016 pointing to `special_events(id)`. All ServiceData screens use `activeEventId` (= `events.id`), so writes for Sunday services were failing silently with FK violations.
  - Migration remaps existing `special_events.id` values → `events.id` via `legacy_special_event_id`, then re-points all FK constraints to `events(id)`. No code changes required — ServiceData screens already used the correct ID.

### Notes

- `EventChecklist.tsx` is left in place as dead code — safe to remove in a future cleanup pass.
- TypeScript build (`npx tsc --noEmit`) exits clean with zero errors after all changes.

---

## 2026-04-03 (Session 4)

### Summary

Added full **Special Events** support so the team can run non-Sunday services (Good Friday, Christmas Eve, etc.) through the same operational workflow as a regular Sunday. Includes reusable templates, per-event checklists with admin inline editing, and chronological session navigation that mixes Sundays and events in one unified sidebar. Fixed several bugs discovered during Good Friday use.

### Completed

- **Database schema** (`supabase/migrations/014_add_special_events.sql`):
  - Five new tables: `event_templates`, `event_template_items`, `special_events`, `event_checklist_items`, `event_checklist_completions`.
  - Added `event_id` column to all operational tables: `issues`, `attendance`, `loudness`, `weather`, `evaluations`, `runtime_values`, `service_records`.
  - Made `sunday_id` nullable on all operational tables (existing rows unaffected).
  - Partial unique indexes replace simple unique constraints so the same uniqueness guarantees work for both Sunday rows and event rows.
  - `CHECK (sunday_id IS NOT NULL OR event_id IS NOT NULL)` constraints on all shared tables.
  - Full `public_all` RLS + `GRANT` to `anon`/`authenticated` on all five new tables.

- **Types** (`src/types/index.ts`):
  - Added `EventTemplate`, `EventTemplateItem`, `SpecialEvent`, `EventChecklistItem`, `EventChecklistCompletion` interfaces.
  - Added `Session` discriminated union (`{ type: 'sunday' }` | `{ type: 'event' }`) for unified navigation.
  - `Issue.sunday_id` made nullable; `event_id` added.

- **Context** (`src/context/SundayContext.ts`):
  - Extended `SundayContextType` with `eventId`, `eventName`, `sessionType`, `sessionDate` — fully backward-compatible with all existing screens.

- **Data layer** (`src/lib/supabase.ts`):
  - `getSpecialEventByDate(date)` — looks up a special event on a given date.
  - `loadAllSessions()` — fetches all Sundays and all events, merges into a single chronologically-sorted `Session[]`.
  - `getOperationalSession()` — determines whether the operational date resolves to a Sunday or a special event.

- **App init & navigation** (`src/App.tsx`):
  - On startup, checks for a special event at the operational date before defaulting to a Sunday.
  - `navigateSunday()` checks for events first, falls back to Sunday lookup.
  - Routes `screen === 'checklist'` to `<Checklist>` or `<EventChecklist>` based on session type.
  - Passes `eventId` to all operational screens.

- **Sidebar** (`src/components/layout/Sidebar.tsx`):
  - Prev/next arrows now step through `allSessions` (Sundays + events mixed in date order).
  - Shows event name as primary label with date below when viewing an event.
  - Purple "Special Event" badge with `CalendarDays` icon.

- **Special Event Manager** (`src/components/admin/SpecialEventManager.tsx`):
  - Admin UI in Settings → Special Events for full CRUD on templates and events.
  - **Templates**: create/edit with name, notes, and checklist items. Items can be pulled from the Sunday checklist ("Add from Sunday checklist" picker) or created as custom items. "Add all (N)" button adds all available Sunday items at once. Picker filters out already-added items.
  - **Events**: create/edit with name, date, time, template selection, and preview of template items. On creation, template items are snapshotted into `event_checklist_items` so later template edits don't affect existing events.
  - **Edit Items on Event**: per-event item editor to add/remove/edit items after creation — changes are isolated to that event.
  - **Save as Template**: create a new template from an event's current checklist items.
  - Errors always visible in a pinned footer banner regardless of scroll position.

- **Event Checklist screen** (`src/screens/EventChecklist.tsx`):
  - Matches Sunday checklist layout exactly: sticky header, progress bar, collapsible section cards, two-column desktop layout (`xl:columns-2`).
  - Initials stored in `localStorage` and reused across checkoffs; sign-off modal as fallback.
  - Supabase Realtime subscription on `event_checklist_completions` for live cross-device sync.
  - **Admin mode**: drag-to-reorder items within sections (persisted to `sort_order`), inline edit modal (label, section, subsection, notes), delete with confirmation, "Add item to {section}" button per section.
  - Admin mode uses `useAdmin()` context — same admin toggle as the Sunday checklist.

- **Operational screens** — all updated to pass `eventId` and query/insert against the correct session:
  - `IssueLog.tsx`: conditional filter and insert (`event_id` vs `sunday_id`).
  - `ServiceData/index.tsx`: passes `eventId` to sub-screens.
  - `ServiceData/Attendance.tsx`: manual upsert for events (partial unique index workaround).
  - `ServiceData/Weather.tsx`: conditional query filter.
  - `ServiceData/Runtimes.tsx`: per-field manual upsert loop for events.
  - `ServiceData/LoudnessLog.tsx`: `loudnessUpsert()` helper used by both 9am and 11am submit paths.
  - `Evaluation.tsx`: conditional filter/insert.

### Bug Fixes

- **"Add All removes all items"**: `Date.now()` returns the same millisecond value in a synchronous `forEach`, giving all new items identical IDs. Fixed by appending a random suffix to every generated ID.
- **"Save Template does nothing"**: Supabase error objects are not JS `Error` instances, so the catch block was displaying "Save failed" instead of the real message. Fixed to extract `.message` from the raw Supabase error object. Error banner moved from inside the scrollable content area to a pinned footer position so it's always visible.
- **"Permission denied for table event_templates"**: Tables existed but `GRANT` statements had not been run for the `anon` role. Fixed by running explicit grants on all five new tables.

### Notes

- Migration `014_add_special_events.sql` must be applied manually in the Supabase SQL editor (tables, RLS, grants).
- The manual upsert pattern (select → update or insert) is required for all event rows due to Supabase's `onConflict` not supporting partial unique indexes.

---

## 2026-04-01 (Session 3)

### Summary

Fixed a root-cause bug where evaluations were being saved to the wrong Sunday's ID (app was defaulting to the *next* Sunday on weekdays instead of the most recent past Sunday). Added a configurable "Sunday Focus Flip" setting so the app knows when to shift attention from last Sunday to the upcoming one. Corrected service phase time boundaries. Cleaned up and reorganized the Settings page. Added countdown-target support to the ProPresenter relay so overrun message timers capture the true total runtime.

### Completed

- **Sunday focus direction fix** (`src/lib/churchTime.ts`):
  - `getOperationalSundayDateString` previously looked *forward* to next Sunday on Mon–Sat. This caused all data entered during the week (evaluations, manual runtimes, etc.) to be saved against the upcoming Sunday rather than the one that just happened.
  - Now defaults to looking *back* to the most recent Sunday on weekdays, flipping forward based on a configurable day + time.

- **Configurable Sunday Focus Flip** (`src/lib/churchTime.ts`, `src/lib/supabase.ts`, `src/App.tsx`, `src/screens/Settings.tsx`):
  - New `sunday_flip_day` and `sunday_flip_hour` keys in `app_config`.
  - Default: Monday at noon — before noon Monday the app stays on last Sunday; after noon it shifts focus to next Sunday.
  - Configurable in Settings → App Settings → Sunday Focus Flip (day dropdown + time dropdown).
  - `loadFlipConfig()` added to `supabase.ts`; `getOrCreateSunday()` accepts `flipDay`/`flipHour` parameters.

- **Service phase time corrections** (`src/lib/serviceStatus.ts`, `src/components/layout/Sidebar.tsx`):
  - Updated phase boundaries to match actual service schedule: Pre-Service 7–9am, Service 1 9–10am, Between Services 10–11am, Service 2 11am–noon, Post-Service noon–6pm.
  - Sidebar fallback hint updated from `8:30 · 10:15` to `9:00 · 11:00`.

- **Evaluation submit error surfaced** (`src/screens/Evaluation.tsx`):
  - `submit()` previously called `setSubmitted(true)` unconditionally regardless of whether the Supabase insert succeeded.
  - Now checks the returned error and shows an alert on failure instead of falsely confirming submission.
  - Fixed `evaluations` table permissions: added `GRANT select, insert ON TABLE evaluations TO anon, authenticated` (must be run manually in Supabase SQL editor).

- **Settings page reorganization** (`src/screens/Settings.tsx`):
  - Sections reordered and regrouped into two clear sections: **App Settings** (Timezone, Sunday Focus Flip) and **Reporting** (Most Recent Sunday PDF, Previous Sunday picker, Summary Email status + admin config).
  - "PDF Export" and "Summary Email" no longer live in separate top-level sections — all reporting output is grouped together.
  - Section header renamed from "Church Settings" to "App Settings".

- **ProPresenter relay: countdown timer support** (`scripts/propresenter-relay.js`, `src/components/admin/RuntimeFieldModal.tsx`, `supabase/migrations/014_add_countdown_target.sql`):
  - New optional `countdown_target` column on `runtime_fields` (e.g. `25:00`).
  - When set, the relay uses ProPresenter's `state` field to compute the true elapsed time: `overran` → target + overrun; `complete` → target; `stopped` → target − remaining.
  - This correctly handles the case where a message timer runs past its configured countdown and ProPresenter starts counting up from zero.
  - Runtime field edit modal exposes the new "Countdown Target" field with explanatory copy.
  - New `--dump-timers` flag added to the relay for inspecting raw ProPresenter timer objects (`node scripts/propresenter-relay.js --dump-timers`); also bypasses the day filter so it works any day of the week.

### Notes

- The `countdown_target` field must be set once per runtime field in the admin UI — ProPresenter's API does not expose the configured timer duration, only the current time and state.
- The `evaluations` table GRANT needs to be run once manually in the Supabase SQL editor (see README).

---

## 2026-03-28 (Session 2)

### Summary

Built the Analytics screen (Dashboard + Data Explorer), refined Dashboard KPIs, and backfilled four years of historical service runtime data by extracting it from the Gameday Checklist PDF archive.

### Completed

- **Analytics screen** (`src/screens/Analytics/index.tsx`, `src/screens/Analytics/Dashboard.tsx`, `src/screens/Analytics/Explorer.tsx`):
  - Full Analytics section added to the app with three tabs: Dashboard, Data Explorer, and Ask a Question (placeholder).
  - Dashboard is the default tab.

- **Dashboard KPI cards** (`src/screens/Analytics/Dashboard.tsx`):
  - Six KPI cards: Avg Attendance, Avg Service Runtime, Avg Message Runtime, Avg Loudness (LAeq 15), Avg Stream Views, and Total Sundays in range.
  - Each card shows an overall value, a 9am / 11am breakdown where applicable, and a delta arrow comparing the selected range to the prior equivalent period.
  - `fmtSecs()` rounds to the nearest whole second before formatting so averages never display decimal seconds (e.g. "53m 9s" not "53m 8.7s").
  - Removed the District Report banner that previously occupied the top of the Dashboard.
  - Added **Avg Message Runtime** as the 6th KPI card — overall average plus separate 9am and 11am breakdowns — sourced from the new `message_run_time_secs` column in `service_records`.
  - KPI grid updated from 5 to 6 columns (`xl:grid-cols-6`).

- **`service_records` table** (`supabase/migrations/012_create_service_records.sql`):
  - New unified analytics table: one row per service per Sunday.
  - Stores attendance, runtime, message runtime, stage flip time, loudness, weather, and stream analytics in one place.
  - Replaces the patchwork of individual operational tables for reporting purposes (those tables remain intact during the transition).
  - C-weighted loudness columns added in `013_add_c_weighted_loudness.sql` (`max_db_c_slow`, `lc_eq_15`).

- **Historical Gameday Checklist PDF extraction** (`scripts/extract-checklist-runtimes.js`):
  - One-shot Node.js script that scans all Sunday folders in the local Google Drive archive (`~/Library/CloudStorage/…/01 Prod Doc Archive`).
  - Finds each `*Gameday Checklist*.pdf`, extracts text with `pdftotext` (falling back to Python `pdfplumber`), and parses three fields:
    - **Service runtimes** (9am + 11am): first and second standalone time values in the Service Data block.
    - **Message runtimes** (9am + 11am): first and second lines in the Service Data block containing "message" + a time value.
    - **Stage flip time**: any line in the document containing "Stage Flip" + a time value.
  - Handles the full format evolution across PDF generations (2021–2025): labels before values, labels after values, message times in comment fields, "1st Message" / "2nd Message" labeling, `MM:SS` vs `H:MM:SS` time formats.
  - Dry-run by default; pass `--write` to upsert into Supabase.
  - Run result: **242 PDFs scanned → 240 parsed → 465 service rows updated** (0 errors, 0 unmatched dates). 2 blank forms (Aug/Sep 2022) correctly skipped.
  - Coverage: service runtimes for all 240 dates (Jun 2021–Mar 2026); message runtimes for 63 dates (mid-2024 onward); stage flip times for 8 dates (Jan 2025 onward).

### In Queue for Next Session

- YouTube analytics importer (`scripts/fetch-youtube.js` is still a stub).
- AI "Ask a Question" tab — natural-language queries against `service_records` via Claude API / Supabase Edge Function.
- Update operational input screens (Loudness Log, Attendance, Runtimes) to write to `service_records` as well as the legacy tables.
- ~~Backfill attendance and loudness into `service_records` from existing legacy tables.~~ (completed)

---

## 2026-03-28

### Summary

Completed the RESI analytics importer, performed a full security audit, and implemented all identified fixes. Updated the README and CHANGELOG to reflect current project state.

### Completed

- **RESI analytics importer** (`scripts/fetch-resi.js`):
  - Fully implemented — no longer a stub.
  - Logs into RESI via Playwright, downloads the session-level CSV for the target Sunday, computes per-service stats, and writes to Supabase.
  - Assigns service names by temporal order of viewer sessions (Traditional / Contemporary).
  - Optional Google Sheets write-back for Church Online unique viewer totals.
  - Supports `--now`, `--date`, and `--dry-run` flags.
  - README updated to reflect completion.

- **Security audit and hardening**:
  - Audited the full codebase for security vulnerabilities. Five issues identified and fixed; three others acknowledged as acceptable trade-offs for a shared internal tool.

  - **Hardcoded fallback admin password removed** (`src/lib/adminApi.ts`):
    - The default fallback `'bfcadmin'` was embedded in compiled frontend JavaScript. Replaced with an empty string so no password can ever match if `VITE_ADMIN_PASSWORD` is not set.

  - **File type validation on photo uploads** (`src/screens/IssueLog.tsx`):
    - The file picker already had `accept="image/*"` on the HTML element. Added a `.filter(f => f.type.startsWith('image/'))` guard in `handleFileChange` so non-image files are also rejected at the JavaScript layer, not just the browser UI.

  - **Storage delete policy tightened** (`supabase/migrations/011_security_hardening.sql`):
    - The original setup allowed any anonymous user to delete any file in the `issue-photos` bucket. The public delete policy has been dropped. Only the service role (edge functions / server-side scripts) can now delete storage objects.

  - **Email table RLS policies made explicit** (`supabase/migrations/011_security_hardening.sql`):
    - `report_email_settings`, `report_email_recipients`, and `report_email_runs` had RLS enabled but no policies defined (Supabase denies all by default in this state, so these were already locked down). Added explicit `as restrictive` deny-all policies for `anon` and `authenticated` roles to make the intent undeniable and guard against accidental future policy additions opening access.

  - **CORS restricted to known origins** (`supabase/functions/*/index.ts`):
    - All three edge functions (`admin-session`, `summary-email-admin`, `push-monday-issue`) previously returned `Access-Control-Allow-Origin: *`. Replaced with a `getCorsHeaders(request)` helper that checks the request `Origin` against an allowlist (`https://bfcproduction.github.io`, `http://localhost:5173`) and echoes back only a matching origin.

  - **Edge functions redeployed** via Supabase CLI to make CORS changes live.

  - **Migration 011 applied** in the Supabase SQL editor.

### Intentionally Not Changed

- `public_all` RLS policies on operational tables (`sundays`, `issues`, `checklist_items`, etc.) — this app has no user accounts by design; the anon key is the intended access method for operators.
- Admin password stored in React state — expected for a shared-password model; the password is never written to `localStorage` or disk.
- CORS not restricting operator access — operators access the app from the same GitHub Pages origin.

### In Queue for Next Session

- YouTube analytics importer (`scripts/fetch-youtube.js` is still a stub).
- Historical data dashboard — trend graphs across loudness, attendance, and stream analytics by Sunday.

---

## 2026-03-23 (Session 2)

### Summary

Audited the README against the actual codebase and corrected it — several features listed as pending were already shipped. Imported three years of historical loudness data from the BFC Audio Loudness Log Google Sheet. Built a full-history loudness PDF export styled to match the Sunday report. Added Sunday time-travel navigation to the sidebar so any past Sunday's data can be viewed in full context.

### Completed

- **README audit and correction** (`README.md`):
  - Verified every "Future Session Notes" and "Still pending" item against live code.
  - Moved to "Live now": drag-to-reorder checklist items, Supabase Realtime subscriptions, section/subsection dropdowns with "Add new…", mobile header logo visibility, desktop checklist two-column layout, sticky header, subsection dedup, auto-delete empty subsections, loudness log design, PDF photo thumbnail exclusion.
  - "Future Session Notes" trimmed to only genuine remaining work.

- **Historical loudness import** (`scripts/import-loudness-history.js`):
  - One-shot script that fetches the BFC Audio Loudness Log Google Sheet as a public CSV export, parses it (with proper handling of quoted date fields containing commas), and upserts rows into Supabase.
  - Dry-run by default; pass `--write` to write to the database.
  - Skips future placeholder rows that have no readings.
  - Imported 144 rows (March 26, 2023 – March 15, 2026) with 0 errors.

- **Loudness full-history PDF export** (`src/lib/generateLoudnessReportHtml.ts`, `src/screens/ServiceData/LoudnessLog.tsx`):
  - New "↓ Full History PDF" button in the Loudness Log screen, next to the "Recent Sundays" label.
  - Fetches all loudness records from Supabase on demand, generates a styled HTML report, and opens the browser print dialog.
  - PDF matches the Sunday report aesthetic: dark header with BFC Production logo, blue-to-green gradient bar, KPI cards, footer.
  - Data grouped by year, each with a year-average row. Values exceeding goal shown in red with a `!` flag.
  - KPI cards: total Sundays logged, 9am avg LAeq 15, 11am avg LAeq 15, total goal exceedances (split by service).

- **Sunday time-travel navigation** (`src/context/SundayContext.ts`, `src/App.tsx`, `src/components/layout/Sidebar.tsx`, `src/lib/supabase.ts`):
  - Chevron `‹` / `›` arrows added to the sidebar date block. Each click steps one Sunday backward or forward.
  - Right arrow disabled when already on this Sunday.
  - Selecting a past Sunday does a read-only lookup (`getSundayByDate`) — no new rows are created for historical dates.
  - `SundayContext` updated with `todaySundayDate`, `isViewingPast`, and `navigateSunday(date)` so the entire app responds to the navigation.
  - All screens (Dashboard, Checklist, Issue Log, Service Data, Evaluation) automatically reload with the selected Sunday's data.
  - Past Sunday indicator: amber "Historical View" badge replaces the live service-phase pill.
  - "Back to Today" link (with rotate icon) appears below the badge when viewing a past Sunday.
  - Date block label changed from "Today" to "This Sunday" when on the current week.

### In Queue for Next Session

- YouTube / RESI analytics importers (`scripts/fetch-youtube.js` and `scripts/fetch-resi.js` are stubs).
- Historical loudness trend graphics and a broader data dashboard (attendance, loudness, stream analytics across time).

---

## 2026-03-23

### Completed

- **PDF export** (`src/lib/generateReportHtml.ts`, `src/lib/reportData.ts`):
  - "Export PDF" button in the new Settings page generates a self-contained HTML report opened in a new tab, then triggers the browser print dialog.
  - Fetches attendance, runtimes, issues, checklist exceptions, evaluations, and weather in one parallel call.
  - Background colors preserved in print output via `print-color-adjust: exact`.
  - BFC Production logo embedded as a base64 data URL so it renders correctly in the print window regardless of the page's asset base path.
  - Resolved issues show a "✓ Resolved" badge in the issues table.
  - Supports exporting "This Sunday" or any of the previous 14 Sundays via a dropdown.

- **Settings page** (`src/screens/Settings.tsx`):
  - Admin-only screen accessible from the sidebar gear icon.
  - PDF Export section: "This Sunday" button and a "Previous Sunday" dropdown.
  - Church Settings section: timezone dropdown (20+ IANA zones) with free-text fallback, saved to `app_config` Supabase table.
  - Summary Email section: full email config (enable/disable, send day/time, reply-to) and recipient management (add/edit/delete/toggle active) — previously in `Service Data → Reporting`.
  - Removed the Reporting tab from Service Data entirely.

- **Configurable church timezone** (`src/lib/supabase.ts`, `src/context/SundayContext.ts`, `src/App.tsx`):
  - Timezone is no longer hardcoded to `America/Chicago`.
  - On startup, `loadChurchTimezone()` reads the `church_timezone` key from `app_config`; falls back to `America/Chicago` if absent.
  - `timezone` is stored in `SundayContext` and consumed throughout the app.
  - `getOrCreateSunday()` accepts a timezone parameter so the correct operational Sunday is identified in any timezone.
  - All `toLocaleTimeString` calls that previously hardcoded `America/Chicago` now pull from context.
  - **Migration required:** `supabase/migrations/008_add_app_config.sql`

- **Issue log — modal removed, inline checkbox** (`src/screens/IssueLog.tsx`):
  - Removed the "How should we handle this?" confirmation modal.
  - Replaced with an inline "Flag for follow-up before next Sunday" checkbox in the new issue form (only visible when `VITE_ENABLE_MONDAY_PUSH=true` and severity is not Low).

- **Issue resolution** (`src/screens/IssueLog.tsx`, `src/types/index.ts`):
  - Added "Mark Resolved" button to each open issue card.
  - Resolved issues move to a dimmed "Resolved" section at the bottom with a timestamp and an admin "Undo" link.
  - Issue badge in the sidebar/nav filters to unresolved issues only.
  - Dashboard high-priority issue banner filters out resolved issues.
  - **Migration required:** `supabase/migrations/007_add_issue_resolution.sql`

- **Runtime timezone fix** (`src/screens/ServiceData/Runtimes.tsx`):
  - `captured_at` display was using the device's local timezone, causing runtimes captured at e.g. 10:20 CDT to display as 9:20 on a device set to CST. Fixed to use `timeZone: timezone` from context.

- **Dynamic service status** (`src/components/layout/Sidebar.tsx`, `src/components/layout/SiteHeader.tsx`):
  - Replaced hardcoded "Pre-Service" badge with a live computed phase using `getServicePhase()`.
  - Updates every 60 seconds. Returns null on non-Sundays (shows a static service time fallback).
  - Phases: Pre-Service · Service 1 · Between Services · Service 2 · Post-Service.

- **Weather import fixes** (`.github/workflows/weather-import.yml`, `scripts/fetch-weather.js`):
  - Cron schedule changed from `*/5 * * * *` (every 5 min every day) to `*/5 * * * 0` (Sundays only), eliminating daily failure notification emails.
  - Script now exits 0 gracefully on DB config errors instead of failing the workflow.

- **Branding** (all screens, components, generated HTML):
  - "Sunday Ops Hub" renamed to "Sunday Ops" everywhere — header, sidebar, PDF footer, page title.

- **Photo attachments for issue logs** (`src/screens/IssueLog.tsx`, `supabase/migrations/009_add_issue_photos.sql`):
  - Multiple photos can be attached to an issue at log time via a file picker in the new issue form.
  - Selected photos show as removable thumbnail previews before submission.
  - Photos upload to Supabase Storage bucket `issue-photos` immediately after the issue is saved.
  - Thumbnail strip renders on each issue card (open and resolved); tapping a thumbnail opens a full-screen lightbox (Escape or tap outside to close).
  - Admins can delete individual photos via a hover-reveal ✕ button; the Storage object is removed alongside the DB record.
  - Deleting an issue also removes all its Storage objects.
  - Upload errors are surfaced in the notice banner rather than silently swallowed.
  - **Migration required:** `supabase/migrations/009_add_issue_photos.sql`
  - **Supabase setup required:** see README for storage bucket and policy instructions.

- **Monday.com photo sync** (`supabase/functions/push-monday-issue/index.ts`):
  - When an issue with photos is flagged for follow-up, the public Storage URLs are appended to the Monday item's update body as numbered links.
  - The edge function now handles `create_update` failures as non-fatal (item creation still succeeds).
  - Supabase DB sync errors inside the edge function are also non-fatal — the function returns 200 if Monday accepted the item.

### Required Supabase Steps (run in SQL Editor)

```sql
-- Migration 007: issue resolution
alter table issues add column if not exists resolved_at timestamptz;

-- Migration 008: app config
create table if not exists app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table app_config enable row level security;
create policy "public_all" on app_config for all using (true) with check (true);
insert into app_config (key, value)
  values ('church_timezone', 'America/Chicago')
  on conflict (key) do nothing;

-- Migration 009: issue photos
create table if not exists issue_photos (
  id           uuid primary key default gen_random_uuid(),
  issue_id     uuid not null references issues(id) on delete cascade,
  storage_path text not null,
  filename     text not null,
  uploaded_at  timestamptz not null default now()
);
alter table issue_photos enable row level security;
create policy "public_all" on issue_photos for all using (true) with check (true);
create index if not exists issue_photos_issue_id_idx on issue_photos(issue_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE issue_photos TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE issue_photos TO authenticated;

-- Storage policies for issue-photos bucket
create policy "allow public uploads" on storage.objects
  for insert to public with check (bucket_id = 'issue-photos');
create policy "allow public reads" on storage.objects
  for select to public using (bucket_id = 'issue-photos');
create policy "allow public deletes" on storage.objects
  for delete to public using (bucket_id = 'issue-photos');
```

### In Queue for Next Session

- **Checklist — subsection dropdown bug:** Adding a new item to an existing subsection creates a duplicate subsection header instead of placing it under the correct one.
- **Checklist — section/subsection as dropdowns:** Section and subsection fields in the item edit modal should be dropdowns of existing values with an "Add new…" option.
- **Checklist — drag-to-reorder (admin only):** Drag handles on each item to reorder within a section, persisted to `sort_order`.
- **Checklist — real-time sync:** Supabase Realtime is enabled on `checklist_completions` and `checklist_items`; subscription code not yet written.
- **Loudness Log — split services:** 9 AM and 11 AM service submissions should be saveable independently.
- **Layout — sticky header / mobile header visibility.**

---

## 2026-03-22

### Completed

- **Checklist — expandable notes** (`src/screens/Checklist.tsx`): Notes on checklist items were previously always-visible as tiny gray text that was easy to miss, and non-admins had no obvious way to find them. Items with notes now show a small `›` chevron next to the task label. Tapping the label toggles the note open or closed with a smooth CSS grid-rows slide animation that pushes the items below it down rather than overlapping anything. Notes are hidden by default.

- **Evaluation screen — full redesign** (`src/screens/Evaluation.tsx`, `src/types/index.ts`):
  - Replaced discipline-based 1–5 ratings (Audio / Video / Lighting / Stage / Stream / Overall) with outcome-based questions any team member can answer honestly regardless of where they were standing during service.
  - Four anchored feel options: Excellent / Solid / Had some rough spots / Significant issues.
  - Conditional broken-moment Yes/No toggle — selecting Yes expands a detail textarea using a CSS grid-rows slide animation.
  - Three text fields: "What worked really well?" (required), "What needed attention?" (optional), "Anything specific to your area?" (optional, with discipline hint copy).
  - Multiple anonymous submissions per Sunday — no login, no user ID, each submit is its own row.
  - Post-submission confirmation with "Submit another response" CTA, designed for shared devices after service.
  - Collapsible aggregate panel below the form: total response count, color-coded feel tally pills, individual response cards showing all filled fields.
  - Stream Analytics panel (YouTube / RESI / Church Online peaks) preserved unchanged.
  - Updated `Evaluation` type in `src/types/index.ts` to match new schema.
  - **Requires Supabase migration** — see README for SQL.

- **Branding — logo and favicon**:
  - Replaced the text placeholder in `SiteHeader` with `BFC_Production_Logo_Hor reverse.png`.
  - Set `BFC_Production_ICON.png` as the browser tab favicon (`public/favicon.png`).
  - Added `public/apple-touch-icon.png` (same icon, exact filename iOS looks for) for reliable home screen bookmarks.
  - Linked `public/manifest.json` in `index.html` for PWA icon resolution on modern iOS.
  - Updated browser tab title from `bfc-sunday-ops` to `BFC Sunday Ops`.

### In Queue for Next Session

- **Checklist — subsection dropdown bug:** Adding a new item to an existing subsection creates a duplicate subsection header instead of placing it under the correct one. Root cause is free-text subsection entry with no deduplication.
- **Checklist — section/subsection as dropdowns:** Section and subsection fields in the item edit modal should be dropdowns of existing values with an "Add new…" option. Subsections with no remaining items should auto-delete.
- **Checklist — drag-to-reorder (admin only):** Drag handles on each item to reorder within a section, persisted to `sort_order` in Supabase.
- **Checklist — real-time sync:** Supabase Realtime is enabled on `checklist_completions` and `checklist_items`. Code for the subscription hooks has not been written yet.
- **Loudness Log — split services:** 9 AM and 11 AM service submissions should be saveable independently.
- **Layout — sticky header:** Site header should be fixed to the top of the viewport on all pages.
- **Layout — mobile header:** Logo/header bar should be visible on mobile viewports.

---

## 2026-03-20

### Completed

- Added Sunday summary email configuration tables:
  - `report_email_settings`
  - `report_email_recipients`
  - `report_email_runs`
- Added protected Supabase edge functions for:
  - admin password verification
  - summary email settings / recipient management
- Moved admin password verification to a server-side function with a local fallback for development.
- Added `Service Data -> Reporting` for:
  - send schedule
  - reply-to address
  - recipient list management
- Added `scripts/send-sunday-summary.js` to gather Sunday checklist, issues, service data, and evaluation notes into a concise HTML + plain text report.
- Added `summary-email.yml` to send the Sunday summary automatically through Google Workspace Gmail API once configured.
- Added a visual email mockup in:
  - `docs/sunday-summary-email-mockup.html`
- Updated README and `.env.example` with the new summary-email setup requirements.

## 2026-03-19

### Completed

- Aligned the repo schema with the live app by adding migrations for:
  - `checklist_items`
  - `runtime_fields`
  - `runtime_values`
  - `weather_config`
- Switched Sunday/date handling to church-local Central time for app and relay logic.
- Updated checklist loading so the dashboard and checklist both use live Supabase checklist data instead of only static seed data.
- Added persistent checklist initials on the checklist page so operators can check off multiple items without re-entering initials each time.
- Fixed ProPresenter runtime indexing to use zero-based clocks, including support for `0` as the first timer.
- Added support for manual-only runtime fields by allowing runtimes with no ProPresenter host.
- Improved runtime admin UI copy so manual-only and connected runtimes are clearer.
- Replaced mock weather behavior with real Supabase-backed weather display and empty states.
- Added admin-configurable weather settings:
  - location label
  - ZIP code
  - pull day
  - pull time
- Added scheduled weather import via `scripts/fetch-weather.js` and `weather-import.yml`.
- Added Monday.com issue push through the Supabase Edge Function:
  - `supabase/functions/push-monday-issue`
- Enabled Monday.com integration through GitHub build-time flag support in the deploy workflow.
- Updated Monday.com issue creation so new Monday items use the issue text without the severity prefix in the item name.
- Added issue titles to the issue log so operators can enter a short issue name plus a separate description.
- Updated Monday.com issue sync so:
  - the issue title becomes the Monday item name
  - the issue description becomes the Monday update body
- Changed operator-facing issue wording from explicit Monday.com language to neutral follow-up language such as:
  - `Log Only`
  - `Address Before Next Sunday`
- Added admin-only issue deletion in the issue log.
- Added placeholder analytics scripts so the repo explicitly reflects missing importer work instead of referencing absent files.
- Updated README to match the actual app scope, setup, and workflows.
- Removed leftover transitional/mockup messaging from:
  - Attendance
  - Evaluation analytics
  - Weather empty state
- Verified live weather import end to end against the production Supabase project.
- Fixed the app and relay to use the operational Sunday date instead of the literal current date.
- Hardened the ProPresenter relay to:
  - create the target Sunday record if needed
  - fall back from HTTP timer endpoints to ProPresenter's TCP/IP API
  - log which transport and endpoint succeeded
- Added relay helper scripts for macOS auto-start:
  - `scripts/run-propresenter-relay.sh`
  - `scripts/install-relay-launch-agent.sh`
- Verified the production relay Mac LaunchAgent setup:
  - repo moved to `/Users/production/Code/BFC-Sunday-Ops`
  - LaunchAgent installed as `com.bfc.sundayops.propresenter-relay`
  - scheduled daily at `05:00`
- Identified and corrected the production host typo from `10.1.51.39` to `10.1.51.139`.
- Documented the relay Mac setup and troubleshooting in:
  - `docs/relay-mac-setup.md`
- Logged the local Supabase CLI in, repaired the remote migration history for:
  - `001`
  - `002`
  - `003`
  - `004`
- Applied `005_add_issue_titles.sql` to the linked Supabase project and redeployed:
  - `supabase/functions/push-monday-issue`
- Pushed the frontend issue-title and wording updates to `main`.

### Notes

- The repo now supports:
  - shared-team checklist usage
  - admin-managed checklist/runtime/weather settings
  - weather scheduling/import
  - Monday.com issue pushing
- Remaining planned work:
  - YouTube / RESI analytics importers
  - historical loudness-log import for reporting and graphics
  - desktop checklist column layout cleanup to avoid large blank gaps between sections
  - downstream reporting / summary-email automation
