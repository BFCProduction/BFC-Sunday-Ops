import type { ReportData } from './reportData'

const SEV_COLORS: Record<string, string> = {
  Low:      '#22c55e',
  Medium:   '#f59e0b',
  High:     '#ef4444',
  Critical: '#dc2626',
}

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatDateLabel(dateStr: string): string {
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
  })
}

function formatEventTimeLabel(time: string | null): string {
  if (!time) return ''
  const [hourStr, minuteStr] = time.split(':')
  const hour = parseInt(hourStr, 10)
  const minute = parseInt(minuteStr || '0', 10)
  if (Number.isNaN(hour) || Number.isNaN(minute)) return time

  const suffix = hour >= 12 ? 'PM' : 'AM'
  const displayHour = hour % 12 || 12
  return `${displayHour}:${minute.toString().padStart(2, '0')} ${suffix}`
}

function formatGeneratedAt(): string {
  return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ' CT'
}

// ── Section heading ───────────────────────────────────────────────────────────
function sectionTitle(text: string): string {
  return `<div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.13em;
    color:#6b7280;padding-bottom:6px;border-bottom:1px solid #e5e7eb;margin-bottom:10px;">${esc(text)}</div>`
}

// ── Attendance ────────────────────────────────────────────────────────────────
function buildAttendance(data: ReportData): string {
  const { attendance } = data
  if (!attendance) {
    return `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#9ca3af;">Attendance not recorded for this event.</div>`
  }
  const count = attendance.count ?? '—'
  const eventTime = formatEventTimeLabel(data.eventTime)
  const serviceLabel = eventTime
    ? `${data.serviceTypeName} (${eventTime})`
    : data.serviceTypeName
  const noteRow = attendance.notes
    ? `<tr><td colspan="2" style="padding:7px 10px;border:1px solid #f3f4f6;font-size:10px;color:#6b7280;
        font-style:italic;">Note: ${esc(attendance.notes)}</td></tr>`
    : ''
  return `<table style="width:100%;border-collapse:collapse;font-size:11px;">
    <thead><tr>
      <th style="${thStyle()}">Service</th>
      <th style="${thStyle()}">Count</th>
    </tr></thead>
    <tbody>
      <tr><td style="${tdStyle()}">${esc(serviceLabel)}</td><td style="${tdStyle()}">${count}</td></tr>
      ${noteRow}
    </tbody>
  </table>`
}

// ── Runtimes ──────────────────────────────────────────────────────────────────
function buildRuntimes(data: ReportData): string {
  const { runtimes } = data
  if (runtimes.length === 0) {
    return `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#9ca3af;">No runtime fields configured.</div>`
  }
  const rows = runtimes.map((r, i) => {
    const even = i % 2 === 1
    return `<tr>
      <td style="${tdStyle(even)}">${esc(r.label)}</td>
      <td style="${tdStyle(even)} font-family:monospace;">${r.value ? esc(r.value) : '<span style="color:#9ca3af;">—</span>'}</td>
    </tr>`
  }).join('')
  return `<table style="width:100%;border-collapse:collapse;font-size:11px;">
    <thead><tr>
      <th style="${thStyle()}">Field</th>
      <th style="${thStyle()}">Value</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`
}

// ── Issues ────────────────────────────────────────────────────────────────────
function buildIssues(data: ReportData): string {
  const { issues } = data
  if (issues.length === 0) {
    return `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#065f46;font-weight:600;">✓ No issues logged for this event.</div>`
  }
  const rows = issues.map((issue, i) => {
    const even = i % 2 === 1
    const color = SEV_COLORS[issue.severity] || '#9ca3af'
    const resolvedBadge = issue.resolved_at
      ? `<span style="display:inline-flex;align-items:center;gap:3px;font-size:8px;font-weight:700;
          background:#ecfdf5;color:#059669;border:1px solid #6ee7b7;border-radius:20px;padding:1px 6px;margin-left:4px;">
          ✓ Resolved
         </span>`
      : ''
    return `<tr>
      <td style="${tdStyle(even)}">
        <span style="display:inline-flex;align-items:center;gap:5px;">
          <span style="width:7px;height:7px;border-radius:50%;background:${color};display:inline-block;flex-shrink:0;"></span>
          ${esc(issue.severity)}
        </span>
      </td>
      <td style="${tdStyle(even)};font-weight:600;">${esc(issue.title)}${resolvedBadge}</td>
      <td style="${tdStyle(even)};color:#6b7280;font-size:10px;">${esc(issue.description || '')}</td>
    </tr>`
  }).join('')
  return `<table style="width:100%;border-collapse:collapse;font-size:11px;">
    <thead><tr>
      <th style="${thStyle()}">Severity</th>
      <th style="${thStyle()}">Issue</th>
      <th style="${thStyle()}">Details</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`
}

// ── Checklist exceptions ──────────────────────────────────────────────────────
function buildChecklistExceptions(data: ReportData): string {
  const { checklistExceptions, checklistTotalItems, checklistCompletedCount } = data

  if (checklistCompletedCount === 0) {
    return `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#9ca3af;">Checklist not started — no items were checked off.</div>`
  }
  if (checklistExceptions.length === 0) {
    return `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#065f46;font-weight:600;">
      ✓ All ${checklistTotalItems} checklist items completed.
    </div>`
  }

  const displayed = checklistExceptions.slice(0, 30)
  const overflow = checklistExceptions.length > 30 ? checklistExceptions.length - 30 : 0

  const rows = displayed.map(item => `
    <div style="display:flex;align-items:flex-start;gap:8px;padding:7px 0;
      border-bottom:1px solid #f3f4f6;font-size:10.5px;">
      <span style="width:14px;height:14px;border-radius:3px;background:#fef2f2;
        border:1px solid #fca5a5;display:flex;align-items:center;justify-content:center;
        flex-shrink:0;margin-top:1px;font-size:9px;font-weight:700;color:#ef4444;">✕</span>
      <div>
        <span style="font-weight:600;color:#111827;">${esc(item.task)}</span>
        <span style="color:#9ca3af;font-size:10px;margin-left:6px;">${esc(item.section)}${item.subsection ? ' · ' + esc(item.subsection) : ''} · ${esc(item.role)}</span>
      </div>
    </div>`).join('')

  const overflowNote = overflow > 0
    ? `<div style="font-size:10px;color:#9ca3af;margin-top:6px;">…and ${overflow} more unchecked items.</div>`
    : ''

  return `<div style="font-size:10px;color:#6b7280;margin-bottom:8px;">
    ${checklistCompletedCount} of ${checklistTotalItems} items completed ·
    ${checklistExceptions.length} unchecked
  </div>
  <div>${rows}${overflowNote}</div>`
}

// ── Weather ───────────────────────────────────────────────────────────────────
function buildWeather(data: ReportData): string {
  const { weather } = data
  if (!weather) {
    return `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;
      font-size:10px;color:#9ca3af;">No weather data recorded for this event.</div>`
  }
  const cells = [
    { l: 'Condition',    v: weather.condition ?? '—' },
    { l: 'Temperature',  v: weather.temp_f != null ? `${weather.temp_f}°F` : '—' },
    { l: 'Wind',         v: weather.wind_mph != null ? `${weather.wind_mph} mph` : '—' },
    { l: 'Humidity',     v: weather.humidity != null ? `${weather.humidity}%` : '—' },
  ]
  return `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;">
    ${cells.map(c => `
      <div style="border:1px solid #e5e7eb;border-radius:6px;padding:9px 10px;">
        <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#9ca3af;">${esc(c.l)}</div>
        <div style="font-size:13px;font-weight:700;color:#111827;margin-top:3px;">${esc(c.v)}</div>
      </div>`).join('')}
  </div>`
}

function thStyle(): string {
  return `background:#f9fafb;font-size:9px;font-weight:700;text-transform:uppercase;
    letter-spacing:.08em;color:#9ca3af;text-align:left;padding:6px 10px;border:1px solid #e5e7eb;`
}
function tdStyle(even = false): string {
  return `padding:7px 10px;border:1px solid #f3f4f6;color:#374151;${even ? 'background:#fafafa;' : ''}`
}

// ── KPI cards ─────────────────────────────────────────────────────────────────
function kpiCard(value: string | number, label: string): string {
  return `<div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;text-align:center;">
    <div style="font-size:24px;font-weight:800;color:#111827;letter-spacing:-.02em;line-height:1;">${value}</div>
    <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;
      color:#9ca3af;margin-top:5px;">${label}</div>
  </div>`
}

// ── Main export ───────────────────────────────────────────────────────────────
export function generateReportHtml(data: ReportData, logoBase64?: string): string {
  const reportDate = data.eventDate || data.sundayDate
  const dateLabel = reportDate ? formatDateLabel(reportDate) : formatDateLabel(new Date().toISOString().slice(0, 10))
  const timeLabel = formatEventTimeLabel(data.eventTime)
  const eventLabel = data.eventName || data.serviceTypeName || 'Selected Event'
  const serviceMeta = [data.serviceTypeName, timeLabel].filter(Boolean).join(' · ')

  const attendanceDisplay = data.attendance?.count != null ? data.attendance.count.toString() : '—'

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>BFC Event Report — ${esc(eventLabel)} — ${esc(reportDate)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: Inter, "Segoe UI", sans-serif;
      background: #f3f4f6;
      padding: 32px 20px 60px;
    }
    .page {
      width: 816px;
      background: #fff;
      margin: 0 auto 40px;
      box-shadow: 0 8px 40px rgba(0,0,0,.22);
    }
    .section { margin-bottom: 22px; }
    @media print {
      body { background: #fff; padding: 0; }
      .page { box-shadow: none; margin: 0; width: 100%; }
      .page-break { page-break-before: always; break-before: page; }
    }
  </style>
</head>
<body>
<div class="page">

  <!-- Header -->
  <div style="background:#1a1a1a;padding:28px 40px 22px;display:flex;align-items:flex-start;justify-content:space-between;">
    <div>
      ${logoBase64
        ? `<img src="${logoBase64}" style="height:28px;width:auto;display:block;" alt="BFC Production" />`
        : `<div style="color:#fff;font-size:17px;font-weight:700;letter-spacing:.02em;">BFC Production</div>`
      }
      <div style="color:#9ca3af;font-size:10px;margin-top:5px;">Bethany First Church · Sunday Ops</div>
    </div>
    <div style="text-align:right;">
      <div style="color:#fff;font-size:20px;font-weight:800;letter-spacing:-.01em;">Event Report</div>
      <div style="color:#9ca3af;font-size:10px;margin-top:4px;">${esc(eventLabel)}</div>
      <div style="color:#9ca3af;font-size:10px;margin-top:4px;">${esc(dateLabel)}${serviceMeta ? ' · ' + esc(serviceMeta) : ''} · Generated ${formatGeneratedAt()}</div>
    </div>
  </div>
  <div style="height:4px;background:linear-gradient(90deg,#2563eb 0%,#10b981 100%);"></div>

  <!-- Page 1 body -->
  <div style="padding:28px 40px;">

    <!-- KPI row -->
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:26px;">
      ${kpiCard(attendanceDisplay, 'Attendance')}
      ${kpiCard(data.issues.length, 'Issues Logged')}
      ${kpiCard(data.checklistExceptions.length, 'Checklist Exceptions')}
    </div>

    <!-- Attendance -->
    <div class="section">
      ${sectionTitle('Attendance')}
      ${buildAttendance(data)}
    </div>

    <!-- Runtimes -->
    <div class="section">
      ${sectionTitle('Service Runtimes')}
      ${buildRuntimes(data)}
    </div>

    <!-- Issues -->
    <div class="section">
      ${sectionTitle('Issues Logged')}
      ${buildIssues(data)}
    </div>

    <!-- Checklist Exceptions -->
    <div class="section">
      ${sectionTitle('Checklist Exceptions — Unchecked Items')}
      ${buildChecklistExceptions(data)}
    </div>

    <!-- Weather -->
    <div class="section">
      ${sectionTitle('Weather Conditions')}
      ${buildWeather(data)}
    </div>

  </div><!-- /page 1 body -->

  <!-- Footer page 1 -->
  <div style="border-top:1px solid #e5e7eb;padding:12px 40px;display:flex;
    align-items:center;justify-content:space-between;">
    <span style="font-size:8.5px;color:#9ca3af;">BFC Sunday Ops · bethanynaz.org · Confidential — internal use only</span>
    <span style="font-size:8.5px;color:#9ca3af;">Page 1 of 1</span>
  </div>


</div><!-- /page -->
</body>
</html>`
}
