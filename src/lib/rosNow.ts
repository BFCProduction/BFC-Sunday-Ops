// Live position in a Run of Service, worked out from the clock.
//
// PCO gives each plan item a computed start time and a length. During the
// service we treat the item whose time window contains "now" as live, mark
// everything that has ended as done, and promote the following item as next.
// This is an estimate from the planned times, not PCO Live's actual position.

export interface RosTimedItem {
  id: string
  item_type: string
  length: number | null              // seconds
  computed_starts_at: string | null  // ISO timestamp
}

export type RosItemState = 'done' | 'now' | 'next' | 'upcoming'

export interface RosLiveState {
  /** True while the clock is inside the show window; false means show no live state. */
  live: boolean
  states: Record<string, RosItemState>
  nowId: string | null
  /** Seconds left in the live item (0 when it has no length). */
  remaining: number
  /** Length of the live item in seconds (0 when unknown). */
  length: number
}

/** Minutes before the first item and after the last one during which the live state shows. */
export const ROS_LEAD_MIN = 30
export const ROS_TAIL_MIN = 15

export function getRosLiveState(items: RosTimedItem[], now: Date): RosLiveState {
  const empty: RosLiveState = { live: false, states: {}, nowId: null, remaining: 0, length: 0 }

  const timed = items
    .filter(item => item.item_type !== 'header' && item.computed_starts_at)
    .map(item => ({ id: item.id, start: Date.parse(item.computed_starts_at as string), length: item.length ?? 0 }))
    .filter(item => !Number.isNaN(item.start))
    .sort((a, b) => a.start - b.start)
  if (timed.length === 0) return empty

  // An item ends after its length, or when the next item starts if it has none.
  const windows = timed.map((item, i) => {
    const nextStart = timed[i + 1]?.start
    const end = item.length > 0 ? item.start + item.length * 1000 : (nextStart ?? item.start)
    return { ...item, end }
  })

  const t = now.getTime()
  const first = windows[0].start
  const last = Math.max(...windows.map(w => w.end))
  if (t < first - ROS_LEAD_MIN * 60_000 || t > last + ROS_TAIL_MIN * 60_000) return empty

  // The live item is the latest one that has started and not yet ended.
  let nowIndex = -1
  for (let i = 0; i < windows.length; i++) {
    if (windows[i].start <= t && t < windows[i].end) nowIndex = i
  }

  const states: Record<string, RosItemState> = {}
  let nextAssigned = false
  windows.forEach((w, i) => {
    if (i === nowIndex) states[w.id] = 'now'
    else if (w.end <= t) states[w.id] = 'done'
    else if (!nextAssigned && w.start > t) { states[w.id] = 'next'; nextAssigned = true }
    else states[w.id] = 'upcoming'
  })

  if (nowIndex === -1) return { live: true, states, nowId: null, remaining: 0, length: 0 }
  const live = windows[nowIndex]
  return {
    live: true,
    states,
    nowId: live.id,
    remaining: Math.max(0, Math.round((live.end - t) / 1000)),
    length: live.length,
  }
}

/** 95 -> "1:35", 3725 -> "1:02:05" */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
