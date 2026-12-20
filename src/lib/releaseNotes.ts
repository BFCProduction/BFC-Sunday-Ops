export interface ReleaseNote {
  date: string
  label: string
  title: string
  summary: string
  points: string[]
}

export const changelogUrl = 'https://github.com/bfcproduction/BFC-Sunday-Ops/blob/main/CHANGELOG.md'

export const releaseNotes: ReleaseNote[] = [
  {
    date: 'Dec 20, 2026',
    label: 'Run of Service',
    title: 'The live timer is run by hand',
    summary: 'The live row and countdown no longer guess from planned times. Whoever is running the service presses Start, then Next as each item begins.',
    points: [
      'Admins and anyone scheduled on the plan see Start service, Back, Next and End above the Run of Service.',
      'The play button on any item jumps straight to it.',
      'Everyone sees the same countdown. Once an item runs over, its timer turns red and counts up.',
    ],
  },
  {
    date: 'Dec 20, 2026',
    label: 'Run of Service',
    title: 'Graphics notes edit both ways with Planning Center',
    summary: 'A Run of Service column can now be a Planning Center note category, like Graphics. Edit it here or in PCO and both stay in step.',
    points: [
      'Edits save to Planning Center with your own PCO login, so you need edit access to the plan in PCO.',
      'Changes made in PCO show up within 2 minutes.',
      'If someone changes the same note in PCO while you type, Sunday Ops tells you instead of overwriting it.',
      'Columns with the same name as a PCO note category (like Graphics) link up on their own. Admins can also edit other PCO note columns, like Lyrics.',
    ],
  },
  {
    date: 'Dec 20, 2026',
    label: 'Run of Service',
    title: 'Drag, resize and hide columns; BPM column',
    summary: 'Set up the Run of Service grid the way you like it, right on the column headers. Your layout is saved to your account.',
    points: [
      'Drag a column header left or right to move it.',
      'Drag the right edge of a header to make a column wider or narrower. Double-click the edge to reset it.',
      'Hover a header and click the eye to hide that column. Bring it back from the Columns button.',
      'New BPM column shows each song’s tempo from Planning Center.',
    ],
  },
  {
    date: 'Dec 20, 2026',
    label: 'Tabs',
    title: 'Run of Service opens each event; Schedule has its own tab',
    summary: 'An event now opens straight to the Run of Service. The schedule and checklist progress each moved to their own place.',
    points: [
      'Six tabs: Run of Service, Schedule, Docs, Checklist, Issue Log and Event Data. On phones they read Service, Schedule, Docs, Checklist, Issues, Data.',
      'Schedule shows the event’s Planning Center times with one NOW marker.',
      'Department readiness is at the top of the Checklist. Tap a department to show only its items.',
      'High-priority issues still show as a red banner above the Run of Service.',
    ],
  },
  {
    date: 'Dec 20, 2026',
    label: 'Docs',
    title: 'Modules is now Docs',
    summary: 'The Docs tab opens straight to the event’s stage plot, input list and run sheets, copied from that event type’s Drive folder.',
    points: [
      'Files named 2026.12.20.1 go to the first service and .2 to the second. Files with no number go to every service that day.',
      'If a file is replaced in Drive, the app picks up the new version within the hour.',
      'Past events keep the files they had that week, so you can always look back.',
      'Celebrate Recovery, BFC Students and BFC College can use their own folders. A special event can point at its own folder from its Docs tab.',
      'Tap the BFC Production logo to go Home.',
    ],
  },
  {
    date: 'Dec 19, 2026',
    label: 'Run of Service',
    title: 'Run of Service is now a rundown with role columns',
    summary: 'The service order from Planning Center now has a column for each crew role, so everyone can keep their cues right next to the item.',
    points: [
      'It’s right on Event Overview (the ROS tab on phones).',
      'You can type in your role’s column when you’re scheduled in that position on the Planning Center plan.',
      'Use the Columns button to reorder or hide columns for yourself. Your setup follows you to any device.',
      'Items changed in Planning Center since you last looked get a yellow tag, like Moved or Length 3:00 → 5:00.',
    ],
  },
  {
    date: 'Dec 13, 2026',
    label: 'Checklist',
    title: 'Checklist stays in sync across the crew',
    summary: 'Checks from other people now show up on your screen on their own, so nobody re-checks items that are already done.',
    points: [
      'Other people’s checks appear live, and the list also refreshes when you come back to the app and every minute.',
      'New refresh button in the checklist header; on phones and tablets you can also pull down from the top to refresh.',
      'If someone already checked an item, their name and time stay on it.',
      'A banner tells you if a check didn’t save, so a lost connection can’t hide a missed item.',
    ],
  },
  {
    date: 'Aug 4, 2026',
    label: 'Event & Workbook Modules',
    title: 'Crew, Supplies, and Intercom are now live modules',
    summary: 'Operational tools can now belong to one Event or be shared across a Workbook, with one consistent module workspace.',
    points: [
      'Crew, Supplies, and Intercom can be added at either the Event or Workbook level.',
      'Workbooks collect their attached Events’ modules behind a focused owner/module switcher.',
      'The old Send Update boundary is retired—these are live documents until the event is over.',
      'Managers organize modules; Admin-only pay, rates, and supply prices stay protected.',
    ],
  },
  {
    date: 'Jul 24, 2026',
    label: 'Sign-in & Data Entry',
    title: 'Switch accounts + save service data on Enter',
    summary: 'Two field-requested fixes for shared-device sign-in and faster, safer service-data entry.',
    points: [
      'New "Log in as someone else" button lets a different person sign in when Planning Center is already active on the device.',
      'On Runtimes, Attendance, and Loudness, pressing Enter now saves the value immediately.',
      'Entered data is no longer lost by leaving the page before clicking Save.',
    ],
  },
  {
    date: 'May 25, 2026',
    label: 'Workbooks',
    title: 'Multi-event scheduling',
    summary: 'A new Workbooks layer coordinates multi-event, multi-day productions above the individual event level.',
    points: [
      'Group events, rooms/locations, and schedule items (calls, rehearsals, meals, transitions, and more).',
      'Assign crew to schedule items and print a coordinated production schedule.',
      'Export a printable schedule for the whole production.',
    ],
  },
  {
    date: 'Apr 26, 2026',
    label: 'Evaluation',
    title: 'Admin response review moved into the app',
    summary: 'Admins can now review submitted post-service evaluations directly from Sunday Ops while operators keep a clean submission-only view.',
    points: [
      'Response summaries appear near the top of the Evaluation screen.',
      'Submitted notes and broken-moment details are visible to admins.',
      'Event report export still includes the full evaluation context.',
    ],
  },
  {
    date: 'Apr 25, 2026',
    label: 'Navigation',
    title: 'Home-first event navigation',
    summary: 'Sunday Ops now opens on a dedicated Home layer so teams can choose the right event before entering the event workspace.',
    points: [
      'Current, upcoming, and recent events share one timeline.',
      'Event rows show readiness, checklist progress, issues, and eval status.',
      'Desktop and mobile navigation now treat Home as the primary starting point.',
    ],
  },
  {
    date: 'Apr 25, 2026',
    label: 'Reliability',
    title: 'Event-native history cleanup',
    summary: 'Older issue and evaluation rows were reviewed so historical data lines up with the correct event instead of ambiguous Sunday-level records.',
    points: [
      'Review artifacts make future cleanup safer.',
      'YouTube imports now resolve event IDs before writing analytics.',
      'Riskier historical scripts gained explicit safety guards.',
    ],
  },
]
