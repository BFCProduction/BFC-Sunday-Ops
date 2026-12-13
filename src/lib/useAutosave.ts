import { useCallback, useEffect, useRef, useState } from 'react'

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error'

interface UseAutosaveOptions<T> {
  /** Id of the record the values on screen were loaded for (null before the first load). */
  recordKey: string | null
  /**
   * Everything the save needs. Build it from `recordKey`, not the newly
   * selected record, so a save that fires during a switch writes to the
   * record the values belong to.
   */
  value: T
  /** True when the values on screen belong to the selected record. */
  ready: boolean
  /** Persist `value`. `previous` is the last saved snapshot, or null when there is none. */
  save: (value: T, previous: T | null) => Promise<void>
  /** Quiet time after the last edit before saving. */
  delay?: number
}

interface SaveState {
  key: string | null
  status: AutosaveStatus
  at: Date | null
  error: string
}

interface Baseline {
  key: string
  serialized: string
}

/**
 * Debounced autosave for small forms. The loaded values become the baseline;
 * any change saves `delay` ms after typing stops, on `flush()` (blur, Enter),
 * on `saveNow()` (the Save button), and when the form unmounts or the
 * selected record changes.
 */
export function useAutosave<T>({ recordKey, value, ready, save, delay = 1500 }: UseAutosaveOptions<T>) {
  const serialized = JSON.stringify(value)
  const [state, setState] = useState<SaveState>({ key: null, status: 'idle', at: null, error: '' })

  const baselineRef = useRef<Baseline | null>(null)
  const latestRef = useRef({ value, serialized, key: recordKey })
  const saveRef = useRef(save)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chainRef = useRef<Promise<boolean>>(Promise.resolve(true))
  const mountedRef = useRef(true)

  useEffect(() => {
    latestRef.current = { value, serialized, key: recordKey }
    saveRef.current = save
  })

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
  }

  /** Save the latest snapshot. With force, save even if nothing changed. */
  const run = useCallback((force = false): Promise<boolean> => {
    clearTimer()
    // Capture now: by the time an earlier save finishes, the form may show another record.
    const baseline = baselineRef.current
    const { value: current, serialized: currentSerialized, key } = latestRef.current
    if (key === null) return chainRef.current
    const sameRecord = baseline !== null && baseline.key === key
    if (!force && (!sameRecord || currentSerialized === baseline.serialized)) return chainRef.current
    const previous = sameRecord ? JSON.parse(baseline.serialized) as T : null

    const next = chainRef.current.then(async () => {
      if (mountedRef.current) setState(s => ({ ...s, key, status: 'saving', error: '' }))
      try {
        await saveRef.current(current, previous)
        if (baselineRef.current?.key === key) {
          baselineRef.current = { key, serialized: currentSerialized }
        }
        if (mountedRef.current) setState({ key, status: 'saved', at: new Date(), error: '' })
        return true
      } catch (err) {
        if (mountedRef.current) {
          setState(s => ({
            ...s,
            key,
            status: 'error',
            error: err instanceof Error ? err.message : 'Could not save.',
          }))
        }
        return false
      }
    })
    chainRef.current = next
    return next
  }, [])

  // Baseline when values load; save pending edits when the record changes.
  useEffect(() => {
    if (!ready) {
      if (baselineRef.current) {
        void run()
        baselineRef.current = null
      }
      return
    }
    if (!baselineRef.current || baselineRef.current.key !== recordKey) {
      baselineRef.current = recordKey === null ? null : { key: recordKey, serialized }
      return
    }
    if (serialized === baselineRef.current.serialized) return
    clearTimer()
    timerRef.current = setTimeout(() => { void run() }, delay)
  }, [ready, recordKey, serialized, delay, run])

  // Save on unmount (leaving the tab) and warn before closing with unsaved edits.
  useEffect(() => {
    mountedRef.current = true
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const baseline = baselineRef.current
      if (baseline && latestRef.current.serialized !== baseline.serialized) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      mountedRef.current = false
      void run()
    }
  }, [run])

  const current = ready && state.key !== null && state.key === recordKey
  return {
    status: current ? state.status : 'idle' as AutosaveStatus,
    savedAt: current ? state.at : null,
    error: current ? state.error : '',
    /** Save now if there are changes (blur / Enter). */
    flush: useCallback(() => run(false), [run]),
    /** Save now even if unchanged (the Save button). */
    saveNow: useCallback(() => run(true), [run]),
  }
}
