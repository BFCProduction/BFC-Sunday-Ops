# BFC Sunday Ops

Internal event-production operations app for the BFC production team.

This project uses three access levels: User, Manager, and Admin. Users work live operational content, Managers also organize Event and Workbook modules, and Admins control access, PCO-folder defaults, financial data, and destructive settings. The longer-term roadmap still includes invited users without Planning Center accounts and a separate analytics-viewing capability.

Live app: [https://bfcproduction.github.io/BFC-Sunday-Ops/](https://bfcproduction.github.io/BFC-Sunday-Ops/)

## Product Roadmap

The durable product direction, confirmed decisions, technical foundations, and future-session handoff guide live in [`docs/product-roadmap.md`](docs/product-roadmap.md).

The current authorization and policy review, including per-finding deployment status and the staged containment order, lives in [`docs/security-inventory.md`](docs/security-inventory.md). SEC-01, SEC-02, and SEC-09 are deployed and verified; SEC-03 and SEC-05 have verified module/publication containment with their remaining domains explicitly tracked.

The confirmed Event/Workbook module ownership model, access levels, PCO-folder defaults, and phased migration rules live in [`docs/module-architecture.md`](docs/module-architecture.md).

The exact Phase 1–3 implementation, production data reconciliation, security probes, and live desktop/mobile verification are recorded in [`docs/module-system-deployment.md`](docs/module-system-deployment.md).

## Current Scope

- Home landing screen built around the focus event and the event timeline (current, upcoming, recent). On phones, a small "More" row links to Workbooks, Settings, New event (managers) and Production Support. Release notes ("What's New") live in a Settings tab
- Dark mode, toggled per device by anyone from the moon/sun button at the right of the top bar (`SiteHeader`, `toggleTheme()` in `src/lib/theme.ts`). Implemented as one stylesheet (`src/styles/dark.css`) that re-maps the light utilities under `html.dark` using `--dark-*` tokens; when adding a new light gray or tint class, add its dark mapping there
- Run of Service live state: run by hand. Admins and anyone scheduled on the event's PCO plan press **Start service**, **Next**, **Back**, **End**, or the play button on any item; the live item is highlighted with a countdown from its PCO length (red and counting up once it runs over), finished items dim and the next one is marked. Kept per event in `ros_event_live` (migration `078`), shared through the `run-of-show` function (`set_live`), polled every 3 seconds while a service is running, with the countdown lined up to the server clock (`src/lib/rosNow.ts`, tests in `tests/rosNow.test.ts`). Nothing is estimated from planned times.
- Visual system ("Clean house", Dec 2026): BFC Production black and white. Semantic colour tokens are CSS variables (light in `src/index.css`, dark in `src/styles/dark.css`) exposed as Tailwind colours: `frame` (header, sidebar, tab bar), `page`, `surface`, `ink`, `ink-muted`, `line`, and `accent` / `accent-hover` / `accent-ink` for primary actions. Use `bg-accent text-accent-ink hover:bg-accent-hover` for a primary button, `border-accent`/`ring-accent` plus `bg-gray-100` for a selected state, and `focus:border-accent` for inputs, not blue. Smallest text is `text-xs` (12px). `gray` is Tailwind's neutral scale. The page behind the app (`html`/`body`), `theme-color` in `index.html` and the manifest colours are all the frame black (`#0b0b0b`) in both themes, so the phone status bar and overscroll area match the header; keep them in step if `--frame` changes. Colour is reserved for the six department colours (`ROLE_COLORS`) and status
- Event checklist with initials, timestamps, and expandable item notes. On phones the header is a single compact line with a scrolling row of role chips. The whole row is the tap target, the role filter and a "Hide done" toggle are remembered on each device, and an accidental uncheck can be undone
- Issue log with severity tracking, photo attachments, resolution, and Monday.com follow-up sync
- Attendance, runtime, loudness, and weather tabs (Weather, loudness averages and loudness history are admin-only; crew see only the entry forms)
- Admin Settings page: event-based report export, configurable church timezone, checklist template manager, and People & Access admin management
- Admin mode for checklist items, runtime definitions, issue cleanup, and weather settings
- Event/service report export with logo, KPIs, attendance, runtimes, issues, checklist exceptions, and weather
- Event-native service data and analytics path: attendance, runtimes, loudness, weather, stream analytics, and imports sync through event-linked `service_records`
- **Unified events** — Sunday services and standalone events share one chronological event model, with reusable templates, template seeding at event creation, per-event checklist snapshots, and unified navigation
- **Manual event creation** — all events are created in Sunday Ops via the "New Event" modal; multiple events of the same type can exist on the same date (Easter, extra traditional services, etc.)
- **Event-native standalone event creation** — new standalone events no longer create `special_events` bridge rows; template seeding writes checklist rows directly against `events.id`
- **Admin-only event deletion** — admins can delete events from the desktop session picker via a hover-reveal trash icon with a two-step confirmation; deletes are routed through the protected `event-admin` Supabase Edge Function and public `events` table deletes are blocked by migration `037`
- **People & Access** — Settings section lets Admins view everyone who has logged into Sunday Ops (with last login dates) and assign User, Manager, or Admin access, backed by the `user-admin` Edge Function
- **PCO plan linking** — events can optionally link to a Planning Center plan via an in-app picker; multiple Sunday Ops events can link to the same PCO plan
- **PCO schedule integration** — the dashboard "Today's Schedule" pulls event-specific plan times from the linked Planning Center plan when available. On phones the Event Schedule card collapses to a one-line "Now / Next" summary (remembered per device)
- **Run of Service** (`src/screens/RunOfShow.tsx`, edge function `run-of-show`, Dec 2026; called "Run of Show" before Dec 19, and code/table names still use `ros`/`run-of-show`) — the first tab of every event (Event Overview); the full-page view at `#/run-of-show/<id>` still works for old links. A Rundown Studio-style grid of the PCO plan with crew role columns. PCO owns items and order (copied into `ros_items` on open and every 2 minutes while open; never edited here). Role columns (`ros_columns`) are mapped in Settings → Run of Service to PCO team positions; people scheduled on that event's plan in a column's positions can edit it, admins can edit any column, everyone can read all. Cells (`ros_cells`) are keyed by PCO item id so notes follow reorders and renames; other people's edits arrive by 20-second polling (the app's custom sessions can't use Supabase Realtime with RLS). Each person reorders (drag a header), resizes (drag a header's right edge; double-click resets) and hides (eye on hover, or the Columns button) columns for themselves, saved in `ros_user_prefs` (`column_order`, `hidden`, `widths`). Start times follow PCO: pre-service items count back from the service start time, the rest count forward (PCO `service_position` is `pre`/`during`/`post`). Fixed PCO columns: Start, Length, Key and BPM (song arrangement BPM, `ros_items.bpm`). PCO item-note categories appear as read-only columns, unless a role column is linked to that category: automatically when the column's name matches a PCO note category for the service type (`ros_note_categories`, refreshed each sync; e.g. Graphics), or explicitly via `ros_columns.pco_note_category`. A linked role column shows the PCO note, and edits save to Planning Center with the editor's own PCO login (PCO permissions apply), with a conflict check against PCO's current text before each write; PCO edits come back on the 2-minute re-check. Unlinked PCO note columns are editable by admins and save to PCO the same way. Items changed in PCO since the person last opened the rundown (`ros_event_views`) are tagged (Added, Moved, Renamed, Length, Description/PCO notes edited) and removed items are listed; notes on a removed item are kept and return if the item comes back (same PCO id, or same title in the same plan). During the service it marks the current item with a countdown and dims finished ones; the live item is advanced by hand (Start / Next / Back / End, `ros_event_live`)
- **PCO sync** — updates existing manually-created events with PCO plan metadata (name, date); no longer auto-creates Sunday Ops events
- **URL routing** — the screen and event live in the URL hash (`#/checklist/<event-id>`), so refresh, back/forward and shared links work; without a hash the app restores the device's last route from the past 6 hours, else opens Home (`src/lib/route.ts`)
- **Mobile floating pill nav** — bottom navigation on mobile is a black floating pill (the shared `--frame` colour) with white active state and a white dot indicator. Six tabs: Service (Run of Service), Schedule, Docs, Checklist, Issues, Data. The desktop sidebar uses the full names (Run of Service, Schedule, Docs, Checklist, Issue Log, Event Data). Home is the BFC Production logo in the header.
- **Docs tab** (`#/docs/<event-id>`, formerly Modules) — opens straight to the event's production documents. Upcoming events follow their Drive folder (event type folder from Settings → Docs, or the event's own folder); the banner links to it. Once the event's date has passed, the tab says the files are kept as they were that week. Managers can point a special event at its own folder (paste a Drive link) or add a file by hand. Crew, Supplies, Intercom and Input List modules are added from Workbooks now; an event that already has one shows it under "Other modules on this event".
- **Event and Workbook Modules** — live operational documents owned by exactly one Event or Workbook, managed from the Workbook's Modules tab. Desktop uses owner/module tabs; mobile uses accordions. Managers can add, rename, reorder, archive, restore, and apply PCO-folder defaults without deleting module contents.
- **Production Documents module** — Event- or Workbook-owned stage plots, input lists, run sheets, and other files; Google Drive auto-sync via a service account + filename convention; signed PDF uploads or Drive/Sheets links for signed-in users; Manager-only deletion; document-type tabs open the active document directly, with a compact selector when a type contains multiple files.
- **Workbooks** — a scheduling layer above events for multi-event / multi-day productions (conferences, assemblies). Reachable from the sidebar, mobile nav, and Home. Schedule/configuration writes remain gated while every signed-in user can edit live module content and Managers/Admins organize modules. Includes:
  - **Workbook library + focused workspace** — Workbooks opens to a dedicated library for choosing or creating a production. Opening a workbook uses the full content width, with an **All Workbooks** control to return to the library instead of a permanent workbook-switching rail.
  - **Workbook Settings** in Settings (admin-only): a tabbed configuration area for Locations, Departments, Roles (+ hourly rate), schedule-item Types, Intercom, and room Input Lists. Ordered lists use drag-and-drop and workbook selectors respect the saved order.
  - **PCO-first event manager** — the Events tab is a focused list of attached workbook events plus one **Add Event** action. Workbook events are created from Planning Center plans and attached atomically; non-PCO production activities are entered as Schedule items. The plan picker hides plans before the workbook start date and sorts the remaining plans chronologically.
  - **Schedule** — a chronological Detail view plus **By Room** and **By Department** views on a shared time-axis grid (time down the left, one column per room/department, items positioned by real start/end, same-column overlaps flagged as conflicts). Day-N labels (Day 1 = the workbook's earliest event).
  - **PCO plan times** pulled into the schedule read-only and kept in sync (never stored); each can be assigned a room + departments via an overlay.
  - **Crew module** — Event or Workbook owned, visible and operationally editable by every signed-in user, with assigned people, local roles, call/release times, hours, and drag ordering. Admins can sync each Event Crew module from the linked Planning Center plan and manage paid/volunteer status; pay fields and totals are omitted entirely for non-admins.
  - **Call sheets** — printable per-person schedule (per-day call/release, role, event), with crew avatars.
  - **Crew pay** (admin only) — per-event pay (each crew row's call→release × the role's hourly rate), calculated after protected Admin APIs return the authoritative rate and paid-status fields, shown per row, and totaled per person across the workbook, with a printable business-office pay report. Raw financial tables are service-role-only; public compatibility fields are constrained to zero/false.
  - **Intercom module** — Event or Workbook owned and populated from the relevant Crew modules. Signed-in users can assign wired/wireless/no-intercom packs, set each channel's talk behavior to **Off / Momentary / Latch / Latch-Momentary**, independently set receive behavior to **Off / Listen / Listen on Talk**, and add or remove channel columns. **Program** is a simple audio-feed checkbox. Workbook Settings owns global pack capacities, the reusable master channel list, and per-role starting defaults. Over-capacity pack counts are flagged.
  - **Input List module** — a room-aware Event or Workbook document built from reusable location sections, configurable columns, and a drag-ordered connection inventory. Room infrastructure remains location-specific while inputs, outputs, devices, people, destinations, and monitor assignments belong to one module. Verified session APIs autosave cells and location-wide links; spreadsheet navigation, range editing, copy/paste/delete, linked cells, numbered drag-fill, grouped connections, and print-safe connection shading remain intact.
  - **Supplies module** — an Event- or Workbook-owned shopping list for consumables, décor, and miscellaneous purchases. Signed-in users can edit items, descriptions, quantities, departments, and purchase links. Admin-only prices and estimates remain protected and are omitted for everyone else.
  - **Live documents** — module content remains live through the event. The former Send Update/publication workflow is retired; historical schedule snapshots remain preserved as read-only service data.
  - **Workbook print packet** — one Print / PDF control with selectable pages for the detail schedule, room Input Lists, Supplies shopping list, event Intercom Grids, and per-person call sheets. Admins also receive the business-office pay report option; it is absent from non-admin print controls and rejected by the export path for non-admins. Packets print on Letter portrait pages; Input List sections use two balanced tables side by side to preserve readable type without wasting paper.
- GitHub Pages deployment

## Event & Workbook Module Rollout (August 4, 2026)

The first module-system rollout is complete and live:

| Phase | Delivered |
|---|---|
| 1 — Foundation | User/Manager/Admin access, exact Event-or-Workbook ownership, module lifecycle, PCO-grouping defaults, shared server authorization, and protected financial data |
| 2 — Core documents | Event/Workbook workspaces, Workbook aggregation, Production Documents and Input List migration, verified content APIs, and compact spreadsheet-style Input List editing |
| 3 — Operations | Crew, Supplies, and Intercom at either scope; Workbook Schedule/Events/Modules navigation; live-document model; publication retirement; protected module tables and print aggregation |

Production migration preserved all existing content: 143 Production Documents,
356 Input List cells, 26 Crew rows, 4 Supplies rows, 36 Intercom channels, 109
Intercom assignments, and 42 channel states. No migrated content row was left
without a module owner. The starter defaults for new 9:00 and 11:00 Events are
Input List, Production Documents, Crew, and Intercom; Special Events default to
Production Documents and Crew. Existing Events are only changed when a Manager
explicitly applies current defaults.

The live release is commit `b2cbe57`, migrations `063`–`067`, and the verified
`module-admin`, `module-content`, `financial-admin`, and `pco-workbook-crew`
boundaries. See the [production record](docs/module-system-deployment.md) for
the exact verification matrix and the [architecture decision record](docs/module-architecture.md)
for rules future modules must follow.

## What Is Live vs Pending

Live now:
- Checklist blueprint data is seeded into Supabase on first run; live checklist work happens through per-event `event_checklist_items` snapshots.
- Dashboard checklist counts now come from the live event checklist snapshot for the selected event.
- Operators can set persistent checklist initials once and reuse them for multiple checkoffs.
- Checklist items with notes show a chevron button; tapping the chevron slides the note open inline, and tapping anywhere else on the row checks the item.
- Checklist section and subsection fields use dropdowns with an "Add new…" option in the item edit modal; free-text fallback is gone.
- Checklist items can be dragged to reorder within each section in admin mode; order is persisted to `sort_order`.
- Event checklist completions and event checklist items subscribe to Supabase Realtime (both tables are in the `supabase_realtime` publication as of migration `069`) so the list updates across devices without a page refresh. As a fallback the checklist re-reads when the app returns to the foreground, after a reconnect, and every 60 seconds while visible. A header refresh button and pull-to-refresh on phones/tablets force a re-read. Checking an item someone else already checked keeps their name and time.
- Issues capture a short title, description, severity, and optional photo attachments.
- Issue photos upload to Supabase Storage, display as thumbnail strips on each issue card, and open in a full-screen lightbox.
- Issues can be marked resolved; resolved issues move to a dimmed section and are excluded from the sidebar badge and dashboard alert.
- When the Monday.com integration is enabled, every new issue—including Low severity—is saved in Sunday Ops first and then mirrored automatically. Operators do not choose whether to create the follow-up.
- Monday delivery states are visible as pending, syncing, synced, or failed. A signed-in user can retry pending or failed deliveries without creating a second Monday item.
- The protected Edge Function fetches the canonical issue and photo records server-side; attached photo URLs are included in the Monday item update.
- Each issue records who logged it (`reported_by`, `reporter_name`). The name shows next to the time on the issue card, and the Monday update starts with "Logged by: <name>".
- When an issue's Monday item is set to **Done**, Sunday Ops marks the issue resolved ("Done in Monday.com") within 15 minutes, or right away when someone opens the Issue Log. Reopening it in Sunday Ops sticks; it is not re-resolved while the Monday item stays Done.
- Runtime fields are entered by hand (the ProPresenter relay was retired 2026-12-19).
- Runtime captured-at timestamps display in the configured church timezone, not the device timezone.
- Runtime field admin controls are inline on the actual runtime list: admins drag the real row to reorder, use the row pencil to edit, and use **Add Runtime** to create a new row in place.
- Home is the default landing experience: a full-width focus/next event card at the top, then current, upcoming and recent events. Event rows show only the signals that matter (status for today/current, readiness, and active issues). The bottom nav covers the main screens; Home adds a phone-only "More" row for Workbooks, Settings, New event and Production Support. "What's New" release notes are under Settings.
- Desktop navigation separates the global Home layer from the selected event context, event-scoped workspace screens, and admin/global areas.
- Mobile navigation includes Home as the event-selection entry point, so event switching no longer depends on a modal as the primary path.
- Weather location and pull schedule are configured per event in the admin UI.
- Weather is imported automatically through event-level weather config via the weather workflow.
- Weather tab reads from Supabase if weather data exists and otherwise shows an honest empty state.
- Monday.com push can be enabled with the edge function and related secrets.
- Admins can delete issue log entries directly in the app (photos are cleaned up from Storage).
- Admins can delete events from the desktop session picker; deletion is verified server-side by the `event-admin` Edge Function and direct public deletes on `events` are blocked.
- Admin Settings page (gear icon in sidebar) provides event-based report export and church timezone selection.
- Church timezone is configurable in Settings and stored in `app_config`; falls back to `America/Chicago`.
- Report export can generate a PDF-style print report for any unified event/service.
- Dynamic service phase indicator in the sidebar and header (Pre-Service, Service 1, Between Services, Service 2, Post-Service) updates every 60 seconds.
- Summary email has been retired from the product surface. Use Settings → Reporting to export reports manually.
- Post-service evaluation redesigned: anonymous multi-submission, outcome-based questions, conditional broken-moment detail, and admin-only response review in the app UI. Operators can submit evaluations, but non-admins do not see or fetch the aggregate response panel from the Evaluation screen.
- BFC Production branding applied: logo in header, icon as favicon, iOS home screen icon. App name is "Sunday Ops" throughout.
- Header logo is always visible including on mobile viewports.
- Site header is sticky so it remains visible while scrolling.
- Desktop checklist uses a CSS two-column layout (`xl:columns-2`) that keeps sections from breaking across columns.
- Checklist subsection deduplication enforced — new items land in the existing subsection rather than creating a duplicate.
- Empty subsections are auto-deleted when the last item referencing them is removed.
- Loudness Log saves event-scoped readings and syncs them to the matching event-linked analytics row.
- Event/service report export intentionally excludes issue photo thumbnails.
- Historical loudness data imported from the BFC Audio Loudness Log Google Sheet — 144 Sundays (March 2023 – March 2026) via `scripts/import-loudness-history.js`.
- Loudness Log includes a "Full History PDF" button that generates a styled multi-year report matching the Sunday report aesthetic, grouped by year with per-year averages and goal exceedance flags.
- Event Data tabs show recent historical context for the active event type: Attendance, Runtimes, Loudness, and Weather include roughly the past 10 comparable events.
- Sidebar date block has `‹` / `›` chevron arrows to step backward and forward through past Sundays. All screens reload with the selected Sunday's data. Past Sundays show an amber "Historical View" badge and a "Back to Today" link.
- On weekdays the app automatically focuses on the most relevant event using midpoint logic: if the current time is past the halfway point between the last event's end (6 PM approximation) and the next event's start time, focus shifts to the next event. This works for Sunday services, standalone events, and mid-week services with no configuration required.
- Service phase indicator time boundaries corrected: Pre-Service 7–9am, Service 1 9–10am, Between Services 10–11am, Service 2 11am–noon, Post-Service noon–6pm.
- Post-service evaluations now surface Supabase errors on submit instead of silently showing a false success screen.
- Settings page sections: **App Settings** (Timezone), **Reporting** (event report export), **Checklist Templates**, and **People & Access** (admin user management).
- Planning Center auth failures surface as reauth-required states in the plan picker and Dashboard instead of looking like empty schedule data.
- The login screen has a **"Log in as someone else"** button for shared devices. Normal login is the fast one-tap path (reuses the device's active Planning Center session); the switch-account button calls PCO with the `openid` scope and `prompt=select_account` to force the account chooser so a different user can sign in.
- Manual service-data entry (Runtimes, Attendance, Loudness) **autosaves** (`src/lib/useAutosave.ts`): 1.5 s after typing stops, when a field loses focus or Enter is pressed, when leaving the tab, and when switching events (the pending edit goes to the event it was typed for). The Save button stays for a confirming tap and shows "Saved ✓"; a status line reads "Saved at 9:14 AM" or the error with a retry hint. Closing the page with an unsaved edit asks first. Runtimes write only the fields that changed, so other people's entries keep their own values and capture times.

- RESI analytics importer (`scripts/fetch-resi.js`) — logs in via Playwright, downloads the session CSV for the target Sunday, saves the CSV/debug screenshot as workflow artifacts, records an `import_runs` status row, computes per-service stats, and writes to `service_records` / `analytics_records` through Supabase. Supports `--now`, `--date`, and `--dry-run` flags. Manual CSV fallback: `node scripts/import-resi-csv.js --date YYYY-MM-DD --file path/to.csv`.
- Operational scripts are inventoried by trust status in `docs/operational-script-inventory.md`.

- **YouTube views import** (`scripts/fetch-youtube.js`) — every Monday at 8 AM CT, reads the total view count of last Sunday's 9am and 11am streams on the BFC channel and saves it to `service_records.youtube_unique_viewers`, which the attendance sheet sync copies into the sheet's YouTube views column. See **YouTube Views Import**.

- **Historical issue/evaluation review** (`scripts/review-session-assignments.js`) — exports ambiguous Sunday-level issues and evaluations with candidate events, high-confidence suggestions, and blank `assigned_event_id` cells for manual review. Apply mode updates `event_id` only from a reviewed CSV; delete mode removes reviewed rows left unassigned. Session 15 cleanup confirmed 0 Sunday-level issue/evaluation rows remain.

- **Event-native cleanup pass** (`src/lib/supabase.ts`, `src/screens/Checklist.tsx`, `src/screens/Home.tsx`, `src/components/layout/SessionPicker.tsx`) — standalone event creation now seeds checklist items directly with unified `events.id`, regular Sunday services now use event-scoped checklist snapshots, the active app shell no longer exposes a separate legacy `eventId`/`sessionType` context, and dead legacy UI files (`EventChecklist`, `SpecialEventManager`, retired Service Data reporting tab) have been removed.

- **Event layout** — an event opens to the Run of Service (`Dashboard.tsx` → `RunOfShow`, route `#/overview/<id>`), with a banner when High/Critical issues are open. The PCO schedule is its own tab (`Schedule.tsx`, `#/schedule/<id>`; one NOW marker, standard Sunday times as fallback). Department readiness (overall + per-role progress, tap to filter) is at the top of the Checklist.

- **PCO plan items** (`supabase/functions/pco-plan-items/`, no longer used by Event Overview since the Run of Service moved to `run-of-show`):
  - Fetches ordered plan items from the linked PCO plan.
  - Fetches `plan_times` in parallel and computes a cumulative `computed_starts_at` for each item (pre-service items walk backwards from service start; service/post items walk forward).
  - Returns `title`, `item_type`, `length`, `description`, `service_position`, `key_name`, `computed_starts_at`.

- **Home navigation** (`src/screens/Home.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/MobileTabs.tsx`) makes the app feel like a true global starting point instead of half-inside an event. Home surfaces Global Tools (Event Timeline, Production Support, App Updates, Settings for admins, and Create Event for admins), a full-width focus/next event card, current/upcoming/recent event lists, readiness/checklist/issue/evaluation signals, and a public-facing "What's New" update feed. Event workspace screens remain drill-downs from the selected event.

- **Mobile bottom nav** (`src/components/layout/MobileTabs.tsx`) redesigned as a floating dark pill with Home as the primary event-selection entry point.

- **Evaluation response visibility** (`src/screens/Evaluation.tsx`) — all logged-in users can submit event-native evaluations, but only admins see the response summary and submitted notes in the app UI. Event report export includes evaluation responses for admin review.

- **Unified event support** (`src/components/layout/QuickCreateModal.tsx`, `src/components/admin/TemplateManager.tsx`, `src/screens/Checklist.tsx`):
  - Admin-managed event templates (reusable checklist blueprints) and standalone events with name, date, time, and template assignment.
  - Template seeding: when a template is selected in the QuickCreate modal for a standalone event, checklist items are snapshotted into `event_checklist_items.event_id = events.id` at creation time — later template changes don't affect existing events.
  - Events appear chronologically in Home, the sidebar, and the event picker; prev/next navigation steps through the unified event list.
  - Per-event checklists: items can be added, edited, reordered, and deleted per-event in admin mode.
  - **Unified checklist component** (`src/screens/Checklist.tsx`) reads and writes event-scoped checklist snapshots for Sunday services and standalone events.
  - All operational screens (issues, attendance, runtimes, loudness, weather, evaluations) work for events using the same `event_id` column pattern. `event_id` FKs on all operational tables now correctly reference `events(id)`.
  - Template manager in Settings → Checklist Templates (admin only).

- **Analytics screen removed (2026-12-12).** The Dashboard and Data Explorer screens are gone. The attendance Google Sheet ("Stream Analytics Master") is the master record and dashboard for attendance, stream, runtime and loudness data; Sunday Ops stays the place service data is entered, and `attendance-sheet-sync.yml` copies it into the sheet twice a week (see **Attendance Sheet Sync**). The `analytics_records` view remains because the Event Data history tabs and Loudness Log read from it.

- **Manual event creation** (`src/components/layout/QuickCreateModal.tsx`):
  - All events are created in Sunday Ops via the "New Event" modal: event type, name, date, time, optional PCO plan link, optional checklist template, notes.
  - Multiple events of the same type on the same date are fully supported (dropped uniqueness constraint in migration 033).
  - PCO plan picker (`supabase/functions/pco-plans/`) shows recent and upcoming plans grouped by service type with search, sorted ascending by event date; multiple Sunday Ops events can link to the same PCO plan.

- **Admin-only event deletion** (`src/components/layout/SessionPicker.tsx`, `src/components/layout/Sidebar.tsx`, `supabase/functions/event-admin/`, `supabase/migrations/037_admin_only_event_deletes.sql`):
  - Admins see a guarded delete action on each event row in the desktop session picker.
  - The frontend calls the protected `event-admin` Edge Function with the current PCO session token.
  - The Edge Function verifies the session is still valid and belongs to an admin user before deleting the event.
  - Deletion cleans up event-scoped issue photo storage objects, production document storage objects, event checklist data, operational rows, and the legacy `special_events` bridge row when present.
  - Migration `037` removes public delete grants/policies on `events`, so direct anon/authenticated table deletes are blocked even if a non-admin tries to bypass the UI.

- **Dashboard PCO schedule** (`src/screens/Dashboard.tsx`, `supabase/functions/pco-plan-times/`):
  - The dashboard "Today's Schedule" fetches the active event's linked PCO plan times and displays them in the configured church timezone.
  - If an event is not linked to PCO or the PCO call fails, the dashboard falls back to the original static schedule.

- **PCO sync** (`supabase/functions/pco-sync/`, `supabase/migrations/023_pco_sync.sql`):
  - Updates existing events with PCO plan metadata (stamps `pco_plan_id`, refreshes name/date).
  - No longer auto-creates Sunday Ops events — creation is manual only through the "New Event" modal.
  - Special events update only when an existing Sunday Ops event is already linked to the same PCO plan.
  - Called automatically after login and manually via Settings → Sync Now (admin only).
  - `pco-sync`, `pco-plans`, `pco-plan-times`, and `pco-plan-items` refresh expired Planning Center access tokens using the stored refresh token.

- **`service_records` table** (`supabase/migrations/012_create_service_records.sql`, event-native updates in `039`) — unified analytics table with one row per service event when `event_id` is available, storing attendance, runtimes, loudness, weather, and stream analytics in one place.

- **Historical checklist PDF extraction** (`scripts/extract-checklist-runtimes.js`) — one-shot script that scans 242 PDFs from the local Google Drive archive (Jun 2021–Mar 2026), extracts service runtime, message runtime, and stage flip time from each, and upserts into `service_records`. 465 rows backfilled.

Still pending:
- **YouTube views import first run** — needs the one-time YouTube sign-in (see **YouTube Views Import**) before the Monday job can read views
- Historical script burn-down follow-up — see `docs/operational-script-inventory.md` for guarded scripts and remaining archive cleanup.
- Any downstream reporting beyond manual report export
- The `evaluations` table and its rows remain in the database after the Evaluation feature was removed from the app (2026-12-13). Drop it with a migration once the data is no longer wanted.
- Workbook follow-ups: verify crew pay against a real paid production; add payroll review/finalize/lock; confirm the safe no-notify PCO assignment write path; and design the Workbook-wide mobile experience.
- Intercom-specific follow-up: attach assignments to individually tracked packs after the future equipment/assets layer exists. Current assignments intentionally stop at wired vs wireless.

Completed (previously listed as pending):
- Attendance, runtimes, and loudness all save to `service_records` through `src/lib/serviceRecords.ts` (`saveServiceRecord`, `saveServiceRecordRuntimes`). A record's date and service always come from its own event, never from the screen, so a save that fires while someone switches events can't pick up the next event's labels.
- **Service data legacy cleanup** — all `sunday_id` fallback reads removed from Attendance, Runtimes, Weather, LoudnessLog, and Evaluation. Attendance and Loudness now write directly to `service_records` (no more dual-write + sync); the individual `attendance` and `loudness` tables are no longer actively written by the app. LoudnessLog history and Full History PDF export now read from `analytics_records` / `service_records` and correctly include all event-native data.
- Attendance and loudness data backfilled into `service_records` from legacy tables.
- Sunday focus direction corrected (app now defaults to most recent past Sunday on weekdays).
- Evaluation submissions now fail loudly instead of silently.
- PCO OAuth token auto-refresh is implemented in the PCO-facing edge functions.

## Tech Stack

- React + TypeScript + Vite
- Tailwind CSS
- Supabase
- GitHub Pages
- GitHub Actions
- Node.js import scripts

## Supabase Tables

- `sundays` — legacy Sunday records retained for historical bridges and older rows
- `service_types` — service type definitions (`sunday-9am`, `sunday-11am`, `special`)
- `events` — unified event instances (replaces the split between `sundays` and `special_events` in the navigation layer)
- `user_sessions` — PCO OAuth session tokens
- `checklist_items` — Sunday checklist blueprint rows used to seed event snapshots
- `checklist_completions` — legacy Sunday completion rows retained for historical migration/audit compatibility
- `attendance`
- `runtime_fields`
- `runtime_values`
- `issues`
- `issue_photos`
- `loudness`
- `weather`
- `evaluations`
- `stream_analytics`
- `import_runs`
- `report_email_settings` / `report_email_recipients` / `report_email_runs` — retired summary-email tables retained for historical/audit compatibility
- `app_config`
- `ros_columns`, `ros_items`, `ros_cells`, `ros_event_team`, `ros_user_prefs`, `ros_event_views`, `ros_note_categories`, `ros_event_live` (migrations `073`, `075`–`078`) — Run of Service rundown (service-role only; reached through the `run-of-show` edge function)
- `service_records` — unified analytics table, now event-linked by `event_id` when available; queried via the `analytics_records` view
- `event_templates` — reusable checklist blueprints for standalone/event-scoped checklists
- `event_template_items` — checklist items belonging to a template
- `special_events` — legacy bridge table retained for older standalone/non-Sunday events; new standalone event creation writes directly to `events`
- `event_checklist_items` — per-event checklist items (snapshotted from Sunday blueprints or standalone event templates)
- `event_checklist_completions` — completions for event checklist items
- **Workbook Settings / Production Config — account-level reference data managed in Settings (migration `045`):**
  - `locations` — rooms/venues, referenced by workbooks and events (replaces the per-workbook `workbook_locations`, which was dropped)
  - `departments` — production departments used to tag schedule items and crew
  - `roles` — crew roles plus optional `department_id` (migration `049`). The legacy `hourly_rate` compatibility field is fixed at zero; authoritative rates live in service-role-only `role_financials` and are available only through verified Admin APIs (migration `065`).
  - `schedule_item_types` — managed, extensible list of schedule-item types (replaces the old fixed enum)
- `workbooks` — top-level container for multi-event / multi-day productions (name, date range, venue, lifecycle status; legacy sent-version fields are retained only for compatibility)
- `workbook_schedule_items` — typed schedule rows (type is a managed `schedule_item_types` key) with date, start/end time, notes, departments, tags; `location_id` references account `locations`; optionally linked to an `events` row
- `workbook_schedule_assignments` — per-schedule-item crew assignments (real user or open/named slot, role, department)
- `workbook_pco_time_meta` — room + department annotation for a read-only PCO plan time, keyed by (`event_id`, `pco_time_id`) (migration `046`)
- `workbook_crew` — module-owned crew roster: person (PCO user / manual guest / open TBD), role, day, call/release times, and Event/Workbook compatibility fields (migrations `047` and `067`)
  - Migration `052` adds PCO assignment identity/source fields so linked-plan crew can sync without duplicating rows or overwriting Sunday Ops call/release/pay details.
- **Input List room configuration + module values (migrations `053`, `062`, and `066`):**
  - `input_list_sections`, `input_list_columns`, and `input_list_rows` — ordered, location-specific document structure and connection inventory
  - `input_list_room_values` — reusable fixed infrastructure values shown read-only inside workbooks
  - `module_input_list_values` — protected production-specific values keyed to an Event or Workbook module, room connection row, and entry column
  - `workbook_input_list_values` — emptied and access-revoked compatibility table retained during the Phase 2 verification window
  - `input_list_cell_links` — reusable location-wide target/source relationships that resolve against the active workbook (migration `062`)
- **Intercom configuration + module grids (migrations `050` and `067`):**
  - `intercom_pack_types` — account-level wired/wireless availability counts (future specific equipment can attach without replacing the pack type)
  - `intercom_channels` — reusable master channel list, including an explicit Program-feed marker
  - `role_intercom_defaults` / `role_intercom_default_channels` — per-role starting pack, talk mode, listen mode, and Program-feed settings
  - `workbook_intercom_channels` — Event- or Workbook-module channel columns, linked to a master channel or created for one module only
  - `workbook_intercom_assignments` / `workbook_intercom_channel_assignments` — module-scoped crew packs plus independent talk/listen state or Program-feed enablement per channel (expanded by migration `058`)
- `workbook_supplies` — Event- or Workbook-module shopping-list rows; prices remain in the Admin-only financial table
- `workbook_schedule_versions` — preserved historical schedule snapshots; direct browser access and new publication are retired
- `events` also carries `workbook_id`, `workbook_location_id` (now → account `locations`), and `event_end_time` columns for workbook attachment

Functions:
- `publish_workbook_schedule(workbook_id, published_by, snapshot)` — retained only for historical/service-role compatibility; anonymous and authenticated execution is revoked
- `save_module_input_list_values_bulk(module_instance_id, cells)` / `save_input_list_cell_links_bulk(location_id, cells)` — service-role-only bulk saves reached through the verified module content API

Edge Functions (settings):
- `app-config-admin` — admin-only writes to `app_config` (browser has no write grant). Accepts `{ key, value }` for whitelisted keys; currently `church_timezone` (IANA zone).

Edge Functions (workbook):
- `workbook-pay` — Admin-only; verifies the Sunday Ops session through the shared authorization helper and computes workbook pay from protected financial tables.
- `pco-workbook-crew` — admin-only; mirrors non-declined assignments from the **Production** team on every attached event's linked PCO plan into that Event's active Crew module while preserving local call/release, pay, role, and ordering overrides.
- `module-admin` — verified module discovery plus Manager/Admin lifecycle controls and Admin-only PCO-folder defaults.
- `module-content` — verified Input List, Production Document, Crew, Supplies, and Intercom reads/writes for Event and Workbook modules. Users edit live operational content; document deletion requires Manager access; pay/rates/prices require Admin access.

Views:
- `analytics_records` — view over `service_records` that remaps legacy service-type values, exposes event identity/time/labels, and powers the Event Data history tabs and Loudness Log. As of migration `043`, it filters to events with `include_in_analytics = true` plus legacy `service_records` rows that have no `event_id` (pre-events historical data).

Fresh schema setup is represented by running all migrations in order:
- `supabase/migrations/001_initial_schema.sql`
- `supabase/migrations/002_align_runtime_and_checklist_tables.sql`
- `supabase/migrations/003_allow_manual_runtime_fields.sql`
- `supabase/migrations/004_add_weather_config.sql`
- `supabase/migrations/005_add_issue_titles.sql`
- `supabase/migrations/006_add_summary_email_config.sql`
- `supabase/migrations/007_add_issue_resolution.sql`
- `supabase/migrations/008_add_app_config.sql`
- `supabase/migrations/009_add_issue_photos.sql`
- `supabase/migrations/010_add_resi_events.sql`
- `supabase/migrations/011_security_hardening.sql`
- `supabase/migrations/012_create_service_records.sql`
- `supabase/migrations/013_add_c_weighted_loudness.sql`
- `supabase/migrations/014_add_countdown_target.sql`
- `supabase/migrations/015_pco_auth.sql`
- `supabase/migrations/016_add_special_events.sql`
- `supabase/migrations/017_service_types_and_events.sql`
- `supabase/migrations/018_events_unique_constraint.sql`
- `supabase/migrations/019_grant_events_permissions.sql`
- `supabase/migrations/020_runtime_fields_service_scope.sql`
- `supabase/migrations/021_checklist_event_native.sql`
- `supabase/migrations/022_checklist_completions_nullable_sunday.sql`
- `supabase/migrations/023_pco_sync.sql`
- `supabase/migrations/024_service_types_service_role_grant.sql`
- `supabase/migrations/025_events_service_role_grant.sql`
- `supabase/migrations/026_app_config_service_role_grant.sql`
- `supabase/migrations/027_fix_events_unique_constraint.sql`
- `supabase/migrations/028_analytics_records_view.sql`
- `supabase/migrations/029_fix_event_id_fk_to_events.sql`
- `supabase/migrations/030_fix_checklist_event_id_fk_to_events.sql`
- `supabase/migrations/031_email_tables_service_role_grant.sql`
- `supabase/migrations/032_runtime_fields_analytics_key.sql`
- `supabase/migrations/033_drop_sunday_uniqueness.sql`
- `supabase/migrations/034_production_docs.sql`
- `supabase/migrations/035_add_ptz_op_checklist_role.sql`
- `supabase/migrations/036_rename_ptz_op_role_to_ptz.sql`
- `supabase/migrations/037_admin_only_event_deletes.sql`
- `supabase/migrations/038_event_scoped_summary_email_runs.sql`
- `supabase/migrations/039_event_native_service_records.sql`
- `supabase/migrations/040_import_runs.sql`
- `supabase/migrations/041_event_native_weather_config.sql`
- `supabase/migrations/042_event_checklist_snapshots_for_sundays.sql`
- `supabase/migrations/20260503005015_043_include_in_analytics.sql`
- `supabase/migrations/20260503013350_044_service_types_pco_unique.sql`
- `supabase/migrations/20260525233648_workbook_scheduler_foundation.sql`
- `supabase/migrations/20260725020516_045_production_config.sql`
- `supabase/migrations/20260725025843_046_workbook_pco_time_meta.sql`
- `supabase/migrations/20260725031614_047_workbook_crew.sql`
- `supabase/migrations/20260725203121_049_roles_department.sql`
- `supabase/migrations/20260725211500_050_workbook_intercom.sql`
- `supabase/migrations/20260726003000_051_workbook_supplies.sql`
- `supabase/migrations/20260729184500_052_workbook_crew_pco_sync.sql`
- `supabase/migrations/20260730160000_053_workbook_input_lists.sql`
- `supabase/migrations/20260730190000_054_group_input_list_connections.sql`
- `supabase/migrations/20260731140000_055_workbook_crew_manual_order.sql`
- `supabase/migrations/20260731143000_056_workbook_crew_display_names.sql`
- `supabase/migrations/20260731144500_057_workbook_supplies_whole_quantities.sql`
- `supabase/migrations/20260731151500_058_intercom_talk_listen_program_modes.sql`
- `supabase/migrations/20260731170000_059_monday_issue_sync.sql`
- `supabase/migrations/20260731174500_060_monday_sync_legacy_insert_compat.sql`
- `supabase/migrations/20260801030000_061_issue_photos_permissions.sql`
- `supabase/migrations/20260804190000_062_input_list_cell_links.sql`
- `supabase/migrations/20260804210000_063_user_access_levels.sql`
- `supabase/migrations/20260804211500_064_module_foundation.sql`
- `supabase/migrations/20260804213000_065_financial_data_boundary.sql`
- `supabase/migrations/20260804233000_066_phase_2_module_content.sql`
- `supabase/migrations/20260805010000_067_phase_3_operational_modules.sql`
- `supabase/migrations/20261212220000_068_revoke_public_definer_execute.sql`
- `supabase/migrations/20261212233939_069_realtime_event_checklist.sql` (adds the event checklist tables to the `supabase_realtime` publication)

### Evaluation Table Migration (2026-03-22)

The `evaluations` table was redesigned. Run this in the Supabase SQL editor:

```sql
drop table if exists evaluations;

create table evaluations (
  id                   uuid         primary key default gen_random_uuid(),
  sunday_id            text         not null,
  submitted_at         timestamptz  not null default now(),
  service_feel         text,        -- 'excellent' | 'solid' | 'rough_spots' | 'significant_issues'
  broken_moment        boolean,
  broken_moment_detail text,
  went_well            text,
  needed_attention     text,
  area_notes           text
);

alter table evaluations enable row level security;

create policy "Anyone can read evaluations"
  on evaluations for select using (true);

create policy "Anyone can submit evaluations"
  on evaluations for insert with check (true);
```

## Local Development

```bash
npm install --legacy-peer-deps
cp .env.example .env.local
npm run dev
```

The app runs at `http://localhost:5173/BFC-Sunday-Ops/`.

## Environment Variables

Frontend:

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_anon_key_here
VITE_PCO_CLIENT_ID=your_pco_oauth_app_client_id
VITE_ENABLE_MONDAY_PUSH=false
```

Server-side scripts / edge functions:

```bash
SUPABASE_SERVICE_KEY=your_service_role_key
PCO_CLIENT_ID=your_pco_oauth_app_client_id
PCO_CLIENT_SECRET=your_pco_oauth_app_client_secret
MONDAY_API_TOKEN=your_monday_api_token
MONDAY_BOARD_ID=your_board_id
MONDAY_GROUP_ID=optional_group_id
MONDAY_STATUS_COLUMN_ID=optional_status_column_id
MONDAY_ISSUE_ID_COLUMN_ID=required_text_column_id
GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL=service-account@project-id.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
GMAIL_DELEGATED_USER=jerry@bethanynaz.org
REPORT_EMAIL_FROM_NAME=BFC Sunday Ops
REPORT_EMAIL_FROM_ADDRESS=jerry@bethanynaz.org
REPORT_EMAIL_REPLY_TO=production@bethanynaz.org
```

## Runtimes

Runtimes (service, message, stage flip) are typed in by the crew on **Event Data → Runtimes**; admins add or rename runtime fields there. The ProPresenter relay that used to pull clocks automatically was retired on 2026-12-19: its saves had been failing since runtimes moved to per-event rows, and crew entry is the permanent process. The unused relay columns on `runtime_fields` (`host`, `port`, `clock_number`, `pull_day`, `pull_time`, `countdown_target`) are left in place but ignored.

To remove the old relay from the Mac that ran it (CGC), in Terminal as the user that installed it:

```bash
launchctl bootout gui/$(id -u)/com.bfc.sundayops.propresenter-relay
rm ~/Library/LaunchAgents/com.bfc.sundayops.propresenter-relay.plist
```

## Weather Import

Weather settings are managed in the app under `Event Data -> Weather` while in admin mode.

Automatic import is handled by:

```bash
node scripts/fetch-weather.js
```

Useful flag:

```bash
node scripts/fetch-weather.js --now
```

Notes:
- Weather settings are event-level. Each event owns its own `weather_config` row through `weather_config.event_id`.
- Legacy `weather_config` rows such as `default`, `sunday-9am`, and `sunday-11am` are templates for seeding new events, not the runtime source of truth.
- The importer uses [Open-Meteo](https://open-meteo.com/en/docs) for geocoding and weather data.
- It writes imported weather into an event-scoped `weather` row and syncs temperature/condition into the matching event-linked `service_records` row.
- Weather import was verified live on March 19, 2026.

### Historical weather backfill

The Event Data history tabs read weather from `service_records`, not the `weather` table. If `weather_temp_f` is null for older records, use the backfill script:

```bash
node scripts/backfill-service-records-weather.js
```

This fetches historical weather from the Open-Meteo archive API for every past event-linked `service_records` row that is missing weather and has event-level weather config. Safe to re-run — only updates null rows.

To copy event weather from the `weather` table into matching event-linked `service_records` rows:

```bash
node scripts/sync-weather-to-service-records.js
```

## YouTube Views Import

`scripts/fetch-youtube.js` reads the total **view count** of last Sunday's 9am and 11am streams on the BFC YouTube channel (@BethanyNaz, `UCxk8TjnzoxEwpc3ZIvdp-5w`) and saves it to `service_records.youtube_unique_viewers`. Despite its name, that column has always held the sheet's "YouTube views". The attendance sheet sync then copies it into the Attendance tab's YouTube views cell if that cell is empty.

It runs inside `attendance-sheet-sync.yml` on **Monday at 8 AM CT**, just before the sheet sync, so every week is read at the same cutoff (views keep climbing all week). It does not run on Thursday.

```bash
node --env-file=.env.local scripts/fetch-youtube.js --dry-run            # last Sunday, print only
node --env-file=.env.local scripts/fetch-youtube.js                      # last Sunday
node --env-file=.env.local scripts/fetch-youtube.js --date 2026-12-13    # one Sunday
node --env-file=.env.local scripts/fetch-youtube.js --since 2026-11-01   # every Sunday since
node --env-file=.env.local scripts/fetch-youtube.js --overwrite          # replace values already saved
```

How it works:
- RESI streams to the channel and the streams stay there (set to Private after the week). The channel owner's token sees private videos, so the script lists the channel's uploads playlist and reads `statistics.viewCount` and `liveStreamingDetails.actualStartTime`.
- Each stream is matched to a service by its title, then its description ("Traditional" = 9am, "Contemporary" = 11am; specials like "Sing Joy" keep the service name in the description), then its start time (8:45–10:15 CT = 9am, 10:15–12:30 CT = 11am). If a service has two streams (a restart), their views are added and the log says so. The matching rules live in `scripts/lib/youtube-views.js` (tests in `tests/youtubeViews.test.ts`).
- A service that already has YouTube views in Sunday Ops is left alone unless `--overwrite` is passed. Values typed in the sheet always win, because the sheet sync only fills empty cells.
- The job summary lists what was saved, kept, or not found. A failed sign-in or a token for the wrong channel fails the job (GitHub emails it); the sheet sync still runs.
- Until the YouTube secrets exist, the step prints a warning and skips, and YouTube views stay hand-entered.

Required env (GitHub Actions secrets for the workflow):
```
YOUTUBE_CLIENT_ID
YOUTUBE_CLIENT_SECRET
YOUTUBE_REFRESH_TOKEN
SUPABASE_URL
SUPABASE_SERVICE_KEY
```

### One-time YouTube sign-in

YouTube does not give view data to a service account, so a channel manager signs in once:

1. In Google Cloud (the project that holds the Sheets service account), enable **YouTube Data API v3**.
2. Under **Google Auth Platform**, set up the consent screen with the scope `https://www.googleapis.com/auth/youtube.readonly`, and set publishing status to **In production** (in "Testing", Google expires the token after 7 days).
3. Create an OAuth client of type **Desktop app** and copy its client ID and secret.
4. Run `YOUTUBE_CLIENT_ID=... YOUTUBE_CLIENT_SECRET=... node scripts/youtube-auth.js`, open the printed link, sign in, and **choose the Bethany Naz channel** when asked.
5. Save the three printed values as repository secrets `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`.

The script refuses a token for any channel other than `YOUTUBE_CHANNEL_ID` (default @BethanyNaz).

### Historical YouTube import

For past Sundays, use the spreadsheet importer:

```bash
node --env-file=.env.local scripts/import-youtube-history.js --file ~/Downloads/"Stream Analytics Master - 9am Service.csv" --service 9am
node --env-file=.env.local scripts/import-youtube-history.js --file ~/Downloads/"Stream Analytics Master - 11am Service.csv" --service 11am
node --env-file=.env.local scripts/import-youtube-history.js --file ~/Downloads/"Stream Analytics Master - 9am Service.csv" --service 9am --write --confirm-historical-import
```

Reads `Col 0` (date, M/D/YYYY) and `Col 19` (YouTube unique viewers) from the BFC stream analytics spreadsheet exports. Default mode is a preview that shows the resolved `event_id`; writes require `--write --confirm-historical-import` and skip dates without a matching event.

### Historical issue/evaluation review

Older issue and evaluation rows can be Sunday-level instead of event-level. Session 15 cleanup removed the known ambiguous rows and a final export confirmed 0 remain. If new ambiguous rows appear later, export a review artifact before assigning or deleting them:

```bash
node --env-file=.env.local scripts/review-session-assignments.js
node --env-file=.env.local scripts/review-session-assignments.js --reviewed artifacts/reviews/session-assignment-review.csv --dry-run
node --env-file=.env.local scripts/review-session-assignments.js --reviewed artifacts/reviews/session-assignment-review.csv --apply
node --env-file=.env.local scripts/review-session-assignments.js --reviewed artifacts/reviews/session-assignment-review.csv --delete-unassigned --dry-run
```

The export includes row date, title/detail, severity or service feel, created/submitted time, candidate events for that date, and high-confidence suggestions when available. Apply mode only writes `event_id` values that were filled into `assigned_event_id`. Delete mode removes reviewed rows that still have a blank `assigned_event_id`.

## Supabase Storage

### `issue-photos` bucket

Stores photos attached to issue log entries.

#### Setup

1. Create a bucket named `issue-photos` in the Supabase dashboard → Storage.
2. Set the bucket to **Public** (enables public URL access for thumbnails).
3. Run the following in the SQL Editor to allow anonymous uploads and reads:

```sql
create policy "allow public uploads" on storage.objects
  for insert to public with check (bucket_id = 'issue-photos');
create policy "allow public reads" on storage.objects
  for select to public using (bucket_id = 'issue-photos');
create policy "allow public deletes" on storage.objects
  for delete to public using (bucket_id = 'issue-photos');

grant select, insert, update, delete on table issue_photos to anon;
grant select, insert, update, delete on table issue_photos to authenticated;
```

### `production-docs` bucket

Stores PDFs and other files attached to production doc records.

#### Setup

1. Create a bucket named `production-docs` in the Supabase dashboard → Storage.
2. Set the bucket to **Public** (enables public URL access for inline viewing).
3. Run the following in the SQL Editor:

```sql
create policy "allow public uploads" on storage.objects
  for insert to public with check (bucket_id = 'production-docs');
create policy "allow public reads" on storage.objects
  for select to public using (bucket_id = 'production-docs');
create policy "allow public deletes" on storage.objects
  for delete to public using (bucket_id = 'production-docs');
```

4. Run migration `034_production_docs.sql` to create the `production_docs` table.

#### Drive sync setup (Docs tab)

`scripts/sync-production-docs.js` (workflow `docs-sync.yml`, hourly at :23) copies Drive files into each upcoming event's Docs tab (its Production Documents module, created if missing). Required secrets:

- `GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL`
- `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`

**Where files come from.** Each event type links to a Drive folder by folder ID (`service_types.docs_drive_folder_id`, set in **Settings → Docs**, Admin), so renaming a folder never breaks it. Migration 074 links Sunday 9:00 and 11:00 to `01 Sunday Mornings`, Celebrate Recovery to `03 Celebrate Recovery`, BFC Students to `04 BFC Students` and BFC College to `05 BFC College` (all inside `00 Prod Doc This Week`). One event can use its own folder instead (`events.docs_drive_folder_id`, set from the event's Docs tab, Manager), for special events kept in `05 Events`; then every supported file in that folder goes to that event. Both are saved through the `module-admin` edge function (`set_service_type_docs_folder`, `set_event_docs_folder`), which accepts a pasted folder link.

The service account (`sunday-ops-sync@sunday-op-docs.iam.gserviceaccount.com`) needs Viewer access to each folder. "Anyone with the link can view" counts (that's how the four ministry folders are shared). `05 Events` is shared with named people only, so share it (or the event's folder) with the service account before pointing an event at it. A shortcut to a private file, like the `Sunday Mornings - IO` sheet, needs that file shared too; without it Drive answers "File not found" and the run says so.

**Names** (`scripts/lib/docs-matching.js`, tests in `tests/docsMatching.test.ts`):

```
YYYY.MM.DD.N - Description[.ext]   → the Nth service that day of the folder's event types (by start time: .1 = 9:00, .2 = 11:00)
YYYY.MM.DD - Description[.ext]     → every service of those types that day (Celebrate Recovery, Students, College)
<Anything> - IO                    → standing input-list sheet; goes to the next event date, re-copied when edited
```

Undated files inside a dated subfolder (`2026.11.29`, `2026.04.03-05 - Holy Week`) take that folder's date. Subfolders and shortcuts (to files or whole folders) are followed two levels down. In an event's own folder, a `.N` file only matters when several events that day share the folder. A Google Sheet shared by several services is exported one tab per service (tabs matched by start time, like "9am" or "11:00"), otherwise as one PDF.

**What gets copied.** PDFs, images and Google Docs/Sheets/Slides (exported as PDF) up to 50 MB. Set designs, video, audio and backups stay in Drive. Doc type comes from the name: "Stage Plot", "Input List" / "IO", "Run Sheet", otherwise "Other".

**Changes and history.**
- A file whose Drive copy is newer than the app's copy is copied again (same storage path; the viewer adds a version stamp so phones don't show a cached copy).
- A file taken out of Drive is removed from events **after** today. Today's event only gains or updates files, because crews clear the folder on Sunday afternoon.
- **Past events are frozen**: the sync only reads events dated today or later (America/Chicago), so an event's copy never changes after its date. That frozen copy is its history in the app. The Drive archive (`01 Prod Doc Archive`, made by Alan's "Copy Prod Docs to Archive" Apps Script) is separate and unchanged.
- Manual run: Actions → Production Docs Sync → Run workflow; tick **dry_run** to list what would be copied or removed without writing.

## GitHub Workflows

- `deploy.yml`: builds and deploys to GitHub Pages on push to `main`
- `summary-email.yml`: retired placeholder; does not send email
- `quality.yml`: CI quality gate (lint, function checks, tests, build, audit)
- `sunday-analytics.yml`: runs the RESI Playwright importer on Sundays at 19:00 UTC and uploads downloaded CSV / debug screenshot artifacts when present. Pinned to `ubuntu-24.04` for Playwright. A manual run accepts an optional `date` (YYYY-MM-DD) to backfill one Sunday.
- `weather-import.yml`: runs every 5 minutes **on Sundays only** and imports weather once the configured day/time has passed
- `weather-backfill.yml`: manual only; fills missing weather in `weather` and `service_records` from Open-Meteo's archive
- `docs-sync.yml`: runs every hour at :23 (GitHub drops many top-of-the-hour schedules) and copies each upcoming event's Drive docs into its Docs tab (see **Drive sync setup**); a manual run accepts `dry_run`
- `attendance-sheet-sync.yml`: Monday and Thursday 13:23 UTC (7:23 AM CST), plus a backup Monday run at 14:23 UTC (8:23 AM CST) in case GitHub drops the first (it often drops top-of-the-hour schedules; repeats are safe because only blank sheet cells are filled); runs `scripts/sync-attendance-sheet.js` to copy recent Sundays into the attendance Google Sheet (see **Attendance Sheet Sync**). Each Monday run first runs `scripts/fetch-youtube.js` for last Sunday's YouTube views (see **YouTube Views Import**). The Thursday run fails when a Sunday in the window is still missing numbers, so GitHub emails a failure notice. A manual run accepts `since` (YYYY-MM-DD), `youtube` (read YouTube views first, at the current count) and `dry_run`.
- `workflow-keepalive.yml`: monthly; re-enables the scheduled workflows so GitHub's 60-day inactivity rule cannot silently turn them off

Scheduled imports need Node 22+ (`@supabase/supabase-js` requires native WebSocket); all workflows use Node 24.

## Attendance Sheet Sync

The "Stream Analytics Master" Google Sheet is the attendance record and dashboard; Sunday Ops is where the numbers are entered. `scripts/sync-attendance-sheet.js` connects them for 9am (Traditional) and 11am (Contemporary) services from the last 28 days:

- **"Sunday Ops" tab** (app-owned, one row per service, key `yyyy-mm-dd|9` or `|11`): plan title, run time, message run time, flip time, LAeq/LCeq 15, max dB A/C slow and event ID are written from `service_records`. New keys are appended; rows older than the window are never touched, so hand corrections to past Sundays stay. The Attendance tab's columns Z–AG look these up by key.
- **"Attendance" tab** (hand-kept): adds a row for any service in the window that has none yet (matched on date and service; a `Combined` row counts for either), then fills only **empty** cells in In person, Church Online views, Church Online unique viewers, Avg watch time (whole minutes, rounded down), YouTube views (from the Monday YouTube import) and Run time. It never overwrites a typed value and never writes the formula columns K–P.
- **Weather**: the sheet's Weather tab holds hourly temperature and weather code as plain values, back to 2020 (key = Google date serial × 24 + local hour). Each run appends the past hours it doesn't have yet from Open-Meteo (`scripts/lib/sheet-weather.js`) and never changes saved ones. Temp (°F) and Conditions are single formulas in Attendance row 8 (M8, N8) that look up each row's date and start time there, so every service gets weather, midweek and specials included, once the next sync has run. If Open-Meteo is down after three tries, the rest still syncs, the run fails so GitHub emails it, and the next run fills the gap (up to 92 days back). Typing a value anywhere below row 8 in M or N breaks the whole column.
- **Duplicates**: if Sunday Ops has two records for the same date and service, only the one with the most numbers is synced and the run logs a warning for the other.
- **Gaps**: every run lists services missing In person, Church Online unique viewers, YouTube views or Run time in the job summary; with `--fail-on-gaps` (the Thursday run) the job fails so GitHub sends a notification. Errors, including a changed header row (Attendance row 8, or the Sunday Ops tab's `Key…` and `Sunday Ops event ID` headers), also fail the job before anything is written.
- Christmas Eve rows can also show message time, flip time, loudness and plan title: add a row to the Sunday Ops tab with the key `yyyy-mm-dd|hhmm` (e.g. `2026-12-23|1900`), matching the Attendance row's date and start time. The sync leaves these rows alone.
- Specials, Christmas Eve and Easter 8:00 services are not synced; keep adding those with the sheet's Submit row.
- Event names Sunday Ops generates when no PCO plan is linked ("Sunday 11:00 AM · …") are not treated as plan titles.

Run locally with `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and the Google service-account variables set: `node scripts/sync-attendance-sheet.js --dry-run` first, then without `--dry-run`. `--since YYYY-MM-DD` or `--days N` changes the window.

## Monday.com Push

When enabled, the Issue Log mirrors every newly created issue to Monday.com through:

- `supabase/functions/push-monday-issue`

and pulls "Done" back from Monday.com through:

- `supabase/functions/sync-monday-status` — reads the Status column of every open issue's Monday item (plus issues already marked Done, to notice an item moving off Done). Done items set `monday_done_at` and, if the issue is still open, `resolved_at`. The decision logic is `planDoneSync` in `push-monday-issue/logic.ts`. Deployed with JWT verification off; it accepts either a valid `x-session-token` (the Issue Log calls it on open) or an `x-cron-secret` that `check_monday_sync_cron_secret()` (service_role only) matches against the Vault secret `monday_sync_cron_secret`. Optional `MONDAY_DONE_STATUS_COLUMN_ID` (default `status`) and `MONDAY_DONE_LABEL` (default `Done`) function secrets.

Migration `071` enables `pg_net`, generates the Vault secret, adds the check function and schedules the job every 15 minutes. The schedule it creates is:

```sql
select cron.schedule('sync-monday-status', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://jrvootvytlzrymwoufzu.supabase.co/functions/v1/sync-monday-status',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'monday_sync_cron_secret')
    ),
    body := '{}'::jsonb
  )
$$);
```

Production state as of December 13, 2026: migrations `070` and `071` are applied, `push-monday-issue` v22 and `sync-monday-status` are deployed, and the first run resolved 24 issues whose Monday items were already Done (checked 34 open, linked issues). Cron run history: `select * from cron.job_run_details order by start_time desc` and `net._http_response`.

Setup notes:
- Set `VITE_ENABLE_MONDAY_PUSH=true` before building the frontend.
- Add the Monday and Supabase service secrets shown above to your Supabase project for the edge function.
- Add a Monday **Text** column named `Sunday Ops Issue ID` and set `MONDAY_ISSUE_ID_COLUMN_ID` to that column's API ID. The function fails closed when this durable idempotency column is missing.
- Apply migrations `059_monday_issue_sync`, `060_monday_sync_legacy_insert_compat`, and `061_issue_photos_permissions` before deploying the updated Edge Function or frontend.
- Deploy the Edge Function after the migration and secrets, then deploy the frontend.
- Add `VITE_ENABLE_MONDAY_PUSH` as a GitHub Actions secret so the Pages build can enable the UI.
- If `MONDAY_STATUS_COLUMN_ID` is provided, the function will try to set that status column to the issue severity label.

Current production state as of July 31, 2026: migrations `059`, `060`, and `061`, the protected Edge Function, the automatic-mirroring Pages frontend, the Monday `Sunday Ops Issue ID` text column, and its Supabase function secret are deployed. The function is active with JWT verification enabled and rejects unauthenticated requests with `401`. An authenticated production smoke test saved the Sunday Ops issue before delivery, exposed an initial failed state, retried the same issue after the photo-table permission repair, and reconciled to exactly one Monday item with one update. The retained smoke-test issue is resolved in Sunday Ops.

Production verification covered the complete delivery path:

- an unauthenticated function request returned `401` without mutating an issue;
- an authenticated issue was saved in Sunday Ops before external delivery;
- the failed state and retry control remained visible when the first attempt stopped before Monday;
- retrying the same issue after migration `061` produced one Monday item and one update with the correct issue ID;
- the database recorded `synced`, a Monday item ID, no sync error, and a resolved smoke-test record.

Rollback is forward-only: do not edit or delete an applied migration. Disable `VITE_ENABLE_MONDAY_PUSH` and redeploy the frontend before rolling back the function behavior, then use a new migration for any database permission change. Migration `061` repairs the pre-existing Issue Log photo permissions as well as server-side photo lookup, so it should remain in place unless photo access is intentionally being redesigned.

The browser saves the Sunday Ops issue first and sends only its ID to the function. The function requires an unexpired `x-session-token`, claims one delivery attempt, fetches canonical issue/photo data with the service role, and creates:
- a Monday item named from the issue title
- a Monday update containing the full issue description, internal issue ID, and any attached photo URLs as numbered links

The issue row records `not_requested`, `pending`, `syncing`, `synced`, or `failed`. The function combines a deterministic Monday `Idempotency-Key` with the board's `Sunday Ops Issue ID` column, so it can recover an item even if Sunday Ops never received the original create response. Retrying also reuses a stored `monday_item_id`; concurrent requests cannot claim the same issue, and a stale attempt becomes retryable after five minutes. Existing issues that were never pushed are backfilled as `not_requested` rather than becoming an automatic historical backlog. See Monday.com's official [idempotency guidance](https://developer.monday.com/api-reference/docs/idempotency).

Example function deploy command:

```bash
supabase db push
supabase functions deploy push-monday-issue
```

## Report Export

Manual report export lives in `Settings -> Reporting` as a single **Export a Report** control.

- The dropdown selects from unified `events`, so reports can target any Sunday service, combined service, extra service, or special event.
- Reports are generated for one selected event/service at a time.
- Event-native data is used first for checklist completions, attendance, runtimes, weather, issues, and evaluations.
- Older service-data records still work through scoped legacy fallback where applicable. Sunday-level issue/evaluation history needs review assignment before it appears in an event report.
- The export opens a self-contained printable report in a new tab and triggers the browser print dialog.

## Admin Event Deletion

Admins can delete events from the desktop session picker. Deletion is intentionally protected in two places:

- The UI only renders the delete action for admins.
- The `event-admin` Supabase Edge Function verifies the `x-session-token` belongs to an active admin user before deleting anything.

Migration `037_admin_only_event_deletes.sql` removes public delete access from the `events` table. That means event deletion must go through the Edge Function; direct anon/authenticated table deletes are rejected by Supabase.

Deploy the function after adding or changing it:

```bash
supabase functions deploy event-admin
```

## People & Access

Admins can manage access levels from **Settings → People & Access** without touching Supabase directly. The section lists every user who has logged in, shows their last login date, and supports three access levels: User, Manager, and Admin. Managers can manage event and workbook modules; only Admins can change access levels, folder defaults, financial data, and destructive settings. Self-demotion is blocked server-side.

This is backed by the `user-admin` Supabase Edge Function:

```bash
supabase functions deploy user-admin
```

## Notes

- Sunday Ops uses Planning Center sign-in plus server-verified User, Manager, and Admin access levels.
- The module architecture and phased rollout are documented in [`docs/module-architecture.md`](docs/module-architecture.md).
- Retired summary-email tables remain private and are not exposed in the app surface.
- The repo now matches the current checklist/runtime data model better than the original generated README did.
- Scheduled analytics should stay disabled until their backing code exists.
- `supabase/.temp/` is local Supabase CLI state and is intentionally ignored.
- A session-level change summary is tracked in `CHANGELOG.md`.
- Home navigation and evaluation visibility follow-up commits have been pushed to `main` through `b8d66a2`.
- As of the April 17, 2026 cleanup, the unified `events` navigation table is intentionally kept to real Sunday Ops usage: March–April 2026 operational sessions plus future events created manually through **New Event**. Historical analytics before March 2026 remain in `service_records` / `analytics_records` and are separate from the removed navigation events.

## Credentials and Security

**Never commit real credentials, passwords, or API keys to this repo.**

- `.env.local` is gitignored and must stay that way. All real secrets live there or in Supabase project secrets — never in committed files.
- Privileged Edge Functions verify the Planning Center session token and the user's server-side access level before performing protected actions.
- **Database write access (migration 072).** The web app sends the user's session token on every REST request (`x-session-token`, added in `src/lib/sessionFetch.ts`). Row level security checks it against `user_sessions` through `app_private.current_app_user()`: event-day tables (checklists, runtimes, issues, service records, events) need any signed-in user, configuration tables (Settings, templates, input lists, intercom, workbooks, runtime fields, weather config) need Admin, and script-only tables accept no browser writes. Nobody using the anon key can TRUNCATE. New tables get no TRUNCATE for browser roles by default, but still need their own RLS policies: copy the pattern in migration 072.
- **Change log.** Every insert, update and delete on the gated tables lands in `app_private.change_log` (who, when, table, row id, changed columns). Example: `select changed_at, actor, table_name, operation, old_values, new_values from app_private.change_log order by changed_at desc limit 50;`
- **Devices.** A machine that can't sign in can be given a device token: `select app_private.create_device_token('name');` in the SQL editor returns it once (only its hash is stored), and the machine sends it as the `x-device-token` header with "user" access. Revoke with `update app_private.device_tokens set revoked_at = now() where name = 'name';`. None are in use since the relay was retired.
- The Supabase anon key (`VITE_SUPABASE_ANON_KEY`) is intentionally public because it is embedded in the built frontend. It is not an authorization boundary: protected domains must still revoke direct browser access or enforce appropriate policies/functions. Do not confuse it with the service role key (`SUPABASE_SERVICE_KEY`), which must never be committed or exposed to the frontend.
- All other secrets (Monday API token, Google service account key, Gmail delegated credentials) must be added to Supabase project secrets for edge functions and to GitHub Actions secrets for workflows — never hardcoded.
- When in doubt, treat a value as a secret. If it's genuinely non-sensitive (a feature flag, a public URL, a display name), it's fine in committed config.
