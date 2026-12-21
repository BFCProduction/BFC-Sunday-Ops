// Live position in a Run of Service, set by hand.
//
// Someone running the service presses Start / Next / Back / End; the server
// keeps which PCO item is live and when it went live (ros_event_live). Items
// before it in the plan are done, the following item is next, and the live
// item counts down from its PCO length (and keeps counting into overtime).
// Nothing here guesses from the clock: planned times are always off on a
// real Sunday.

export interface RosCueItem {
  id: string
  item_type: string
  length: number | null              // seconds
}

export interface RosCue {
  item_id: string | null
  started_at: string | null          // ISO timestamp, server clock
}

export type RosItemState = 'done' | 'now' | 'next' | 'upcoming'

export interface RosLiveState {
  /** True while an item is live; false means show no live state. */
  live: boolean
  states: Record<string, RosItemState>
  nowId: string | null
  /** The item after the live one (null at the end of the plan). */
  nextId: string | null
  /** The item before the live one (null at the start). */
  prevId: string | null
  /** Seconds since the live item started. */
  elapsed: number
  /** Seconds left in the live item; negative once it runs over. 0 when it has no length. */
  remaining: number
  /** Length of the live item in seconds (0 when unknown). */
  length: number
}

/** Items that can be live, in plan order (headers are section labels, not cues). */
export function cueableIds(items: RosCueItem[]): string[] {
  return items.filter(item => item.item_type !== 'header').map(item => item.id)
}

/** `nowMs` is the current time on the server's clock (local time + offset). */
export function getRosLiveState(items: RosCueItem[], cue: RosCue | null, nowMs: number): RosLiveState {
  const ids = cueableIds(items)
  const index = cue?.item_id ? ids.indexOf(cue.item_id) : -1
  if (index === -1) {
    return { live: false, states: {}, nowId: null, nextId: ids[0] ?? null, prevId: null, elapsed: 0, remaining: 0, length: 0 }
  }

  const states: Record<string, RosItemState> = {}
  ids.forEach((id, i) => {
    states[id] = i < index ? 'done' : i === index ? 'now' : i === index + 1 ? 'next' : 'upcoming'
  })

  const item = items.find(entry => entry.id === ids[index])
  const length = item?.length ?? 0
  const started = cue?.started_at ? Date.parse(cue.started_at) : NaN
  const elapsed = Number.isNaN(started) ? 0 : Math.max(0, Math.floor((nowMs - started) / 1000))
  return {
    live: true,
    states,
    nowId: ids[index],
    nextId: ids[index + 1] ?? null,
    prevId: ids[index - 1] ?? null,
    elapsed,
    remaining: length > 0 ? length - elapsed : 0,
    length,
  }
}

/** 95 -> "1:35", 3725 -> "1:02:05"; negative (overtime) -> "+0:12" */
export function formatCountdown(seconds: number): string {
  const over = seconds < 0
  const s = Math.floor(Math.abs(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  const text = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
  return over ? `+${text}` : text
}
