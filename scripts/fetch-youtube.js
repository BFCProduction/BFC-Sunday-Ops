#!/usr/bin/env node
/**
 * BFC Sunday Ops — YouTube views import
 *
 * Reads the total view count of last Sunday's 9am and 11am streams on the BFC
 * YouTube channel and saves it to service_records.youtube_unique_viewers (the
 * column has always held the sheet's "YouTube views", despite its name).
 * scripts/sync-attendance-sheet.js then copies it into the Attendance tab's
 * YouTube views cell when that cell is empty.
 *
 * It runs Monday 8:23 AM CT (backup 11:23) in attendance-sheet-sync.yml, so every week is
 * read at the same cutoff. Views keep climbing all week; a later manual run
 * reads a later number.
 *
 * RESI streams to the channel and the streams stay there, set to Private after
 * the week, so the channel owner's OAuth token still sees them through the
 * channel's uploads playlist. Matching is by title, then description
 * ("Traditional" = 9am, "Contemporary" = 11am), then stream start time.
 *
 * Existing values win: a service that already has YouTube views in Sunday Ops
 * is left alone unless --overwrite is passed. The sheet's typed values always
 * win, because the sheet sync only fills empty cells.
 *
 * Usage:
 *   node scripts/fetch-youtube.js                     # most recent Sunday
 *   node scripts/fetch-youtube.js --date 2026-12-13   # one Sunday
 *   node scripts/fetch-youtube.js --since 2026-11-01  # every Sunday since
 *   node scripts/fetch-youtube.js --dry-run           # print, write nothing
 *   node scripts/fetch-youtube.js --overwrite         # replace existing values
 *
 * Required env:
 *   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN
 *     (one-time setup: scripts/youtube-auth.js, signed in as a channel manager,
 *     choosing the Bethany Naz channel)
 *   SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_KEY
 * Optional env:
 *   YOUTUBE_CHANNEL_ID (default: the Bethany Naz channel)
 */

import { createClient } from '@supabase/supabase-js'
import { appendFileSync, existsSync, readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { lastSunday, totalsBySundayService } from './lib/youtube-views.js'
import {
  getOrCreateSunday,
  loadServiceTypeMap,
  resolveEventIdForService,
  upsertServiceRecord,
} from './lib/resi-import.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

// @BethanyNaz. (The old live relay pointed at a personal channel by mistake.)
const DEFAULT_CHANNEL_ID = 'UCxk8TjnzoxEwpc3ZIvdp-5w'
const MS_PER_DAY = 86400000

// ─── Args / env ───────────────────────────────────────────────────────────────

function loadLocalEnv() {
  const envPath = join(__dirname, '..', '.env.local')
  if (!existsSync(envPath)) return
  readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const [key, ...rest] = line.split('=')
    if (key?.trim() && rest.length && !process.env[key.trim()]) {
      process.env[key.trim()] = rest.join('=').trim().replace(/^["']|["']$/g, '')
    }
  })
}

function parseArgs(argv) {
  const opts = { date: null, since: null, dryRun: false, overwrite: false }
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split('=')
    const value = () => inline ?? argv[++i]
    if (flag === '--date') opts.date = value()
    else if (flag === '--since') opts.since = value()
    else if (flag === '--dry-run') opts.dryRun = true
    else if (flag === '--overwrite') opts.overwrite = true
    else throw new Error(`Unknown argument: ${argv[i]}`)
  }
  for (const key of ['date', 'since']) {
    if (opts[key] && !/^\d{4}-\d{2}-\d{2}$/.test(opts[key])) throw new Error(`--${key} must be YYYY-MM-DD`)
  }
  return opts
}

/** Sundays to import, oldest first. */
function targetSundays(opts) {
  if (opts.date) {
    if (new Date(`${opts.date}T12:00:00Z`).getUTCDay() !== 0) throw new Error(`${opts.date} is not a Sunday`)
    return [opts.date]
  }
  const latest = lastSunday()
  if (!opts.since) return [latest]
  const out = []
  for (let t = Date.parse(`${latest}T00:00:00Z`); t >= Date.parse(`${opts.since}T00:00:00Z`); t -= 7 * MS_PER_DAY) {
    out.unshift(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

// ─── YouTube ──────────────────────────────────────────────────────────────────

async function getAccessToken() {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.YOUTUBE_CLIENT_ID,
      client_secret: process.env.YOUTUBE_CLIENT_SECRET,
      refresh_token: process.env.YOUTUBE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!json.access_token) {
    const hint = json.error === 'invalid_grant'
      ? ' The refresh token was revoked or expired. Run scripts/youtube-auth.js again and update the YOUTUBE_REFRESH_TOKEN secret.'
      : ''
    throw new Error(`YouTube sign-in failed: ${json.error ?? res.status} ${json.error_description ?? ''}.${hint}`)
  }
  return json.access_token
}

function youtubeApi(token) {
  return async (path, params) => {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || json.error) throw new Error(`YouTube API ${path} ${res.status}: ${json.error?.message ?? res.statusText}`)
    return json
  }
}

/** The signed-in channel's uploads playlist; refuses any other channel. */
async function uploadsPlaylist(yt, expectedChannelId) {
  const data = await yt('channels', { part: 'id,snippet,contentDetails', mine: 'true' })
  const channel = data.items?.[0]
  if (!channel) throw new Error('The YouTube token has no channel. Sign in again and pick the Bethany Naz channel.')
  if (channel.id !== expectedChannelId) {
    throw new Error(
      `The YouTube token is for "${channel.snippet?.title}" (${channel.id}), not ${expectedChannelId}. ` +
      'Run scripts/youtube-auth.js again and choose the Bethany Naz channel when Google asks.'
    )
  }
  return channel.contentDetails.relatedPlaylists.uploads
}

/** Videos added to the channel since `notBefore`, newest first, with views. */
async function recentVideos(yt, playlistId, notBefore) {
  const ids = []
  let pageToken = ''
  for (let page = 0; page < 10; page++) {
    const data = await yt('playlistItems', {
      part: 'contentDetails,snippet', playlistId, maxResults: '50', ...(pageToken && { pageToken }),
    })
    const items = data.items ?? []
    for (const item of items) ids.push(item.contentDetails.videoId)
    const oldest = items.at(-1)?.snippet?.publishedAt
    pageToken = data.nextPageToken
    if (!pageToken || (oldest && Date.parse(oldest) < notBefore)) break
  }

  const videos = []
  for (let i = 0; i < ids.length; i += 50) {
    const data = await yt('videos', {
      part: 'snippet,statistics,liveStreamingDetails', id: ids.slice(i, i + 50).join(','),
    })
    for (const v of data.items ?? []) {
      const live = v.liveStreamingDetails ?? {}
      const started = live.actualStartTime ?? live.scheduledStartTime
      if (!started) continue // an upload, not a stream
      videos.push({
        id: v.id,
        title: v.snippet?.title ?? '',
        description: v.snippet?.description ?? '',
        startedAt: new Date(started),
        views: Number(v.statistics?.viewCount ?? 0),
      })
    }
  }
  return videos
}

// ─── Supabase ─────────────────────────────────────────────────────────────────

async function existingViews(supabase, date, serviceType) {
  const { data, error } = await supabase
    .from('service_records')
    .select('youtube_unique_viewers')
    .eq('service_date', date)
    .eq('service_type', serviceType)
  if (error) throw new Error(`service_records lookup: ${error.message}`)
  return (data ?? []).map(r => r.youtube_unique_viewers).find(v => v != null) ?? null
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  loadLocalEnv()
  const opts = parseArgs(process.argv.slice(2))
  for (const name of ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REFRESH_TOKEN', 'SUPABASE_SERVICE_KEY']) {
    if (!process.env[name]) throw new Error(`${name} is required`)
  }
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  if (!supabaseUrl) throw new Error('SUPABASE_URL is required')
  const supabase = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })

  const sundays = targetSundays(opts)
  console.log(`YouTube views for ${sundays.join(', ')}${opts.dryRun ? ' (dry run)' : ''}`)

  const yt = youtubeApi(await getAccessToken())
  const playlist = await uploadsPlaylist(yt, process.env.YOUTUBE_CHANNEL_ID || DEFAULT_CHANNEL_ID)
  // Streams can be scheduled a few days ahead, so look back a week further.
  const notBefore = Date.parse(`${sundays[0]}T00:00:00Z`) - 7 * MS_PER_DAY
  const videos = await recentVideos(yt, playlist, notBefore)
  const { totals, skipped } = totalsBySundayService(videos, new Set(sundays))

  for (const v of skipped) console.log(`  skip "${v.title}" (${v.date}): ${v.reason}`)

  const serviceTypeIds = await loadServiceTypeMap(supabase)
  const lines = []
  for (const date of sundays) {
    for (const slotKey of ['9', '11']) {
      const entry = totals.get(`${date}|${slotKey}`)
      const label = `${date} ${slotKey === '9' ? 'Traditional' : 'Contemporary'}`
      if (!entry) {
        lines.push(`- ${label}: no stream found`)
        continue
      }
      const how = entry.videos.map(v => `"${v.title}" ${v.views} by ${v.how}`).join(' + ')
      if (entry.videos.length > 1) console.warn(`  ${label}: ${entry.videos.length} streams, views added together: ${how}`)

      const current = await existingViews(supabase, date, entry.slot.serviceType)
      if (current != null && !opts.overwrite) {
        lines.push(`- ${label}: kept ${current} already in Sunday Ops (YouTube now says ${entry.views})`)
        continue
      }
      if (opts.dryRun) {
        lines.push(`- ${label}: would save ${entry.views} (${how})`)
        continue
      }
      const sunday = await getOrCreateSunday(supabase, date)
      const eventId = await resolveEventIdForService(
        supabase, date, serviceTypeIds[entry.slot.serviceSlug], sunday.id, `${slotKey}:00`,
      )
      await upsertServiceRecord(supabase, date, entry.slot.serviceType, sunday.id, eventId, {
        youtube_unique_viewers: entry.views,
      })
      lines.push(`- ${label}: saved ${entry.views} (${how})${eventId ? '' : ', no matching event, saved by date'}`)
    }
  }

  const summary = ['### YouTube views', ...lines].join('\n')
  console.log(`\n${summary}`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
}

main().catch(err => {
  console.error(`YouTube views import failed: ${err.message}`)
  process.exit(1)
})
