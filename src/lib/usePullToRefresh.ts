import { useEffect, useRef, useState, type RefObject } from 'react'

/** Distance (px, after resistance) the user must pull before release triggers a refresh. */
export const PULL_THRESHOLD = 64
const MAX_PULL = 96
const RESISTANCE = 0.5

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return document.scrollingElement as HTMLElement | null
}

/**
 * Touch pull-to-refresh for content that lives inside a scrolling container
 * (the app's <main>). Starts only when the container is scrolled to the top
 * and the finger moves down. Returns the current pull distance so the caller
 * can draw an indicator.
 */
export function usePullToRefresh(
  contentRef: RefObject<HTMLElement | null>,
  onRefresh: () => Promise<unknown>,
  enabled: boolean,
) {
  const [pull, setPull] = useState(0)
  const onRefreshRef = useRef(onRefresh)
  useEffect(() => { onRefreshRef.current = onRefresh }, [onRefresh])

  useEffect(() => {
    const content = contentRef.current
    if (!enabled || !content) return
    const scroller = findScrollParent(content)
    if (!scroller) return

    let startY: number | null = null
    let startX = 0
    let distance = 0
    let tracking = false

    const reset = () => {
      startY = null
      tracking = false
      distance = 0
      setPull(0)
    }

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || scroller.scrollTop > 0) { startY = null; return }
      const target = e.target as HTMLElement | null
      // Leave inputs, drag handles and open modals alone.
      if (target?.closest('input, textarea, select, .touch-none, .fixed')) { startY = null; return }
      startY = e.touches[0].clientY
      startX = e.touches[0].clientX
      tracking = false
    }

    const onMove = (e: TouchEvent) => {
      if (startY === null) return
      const dy = e.touches[0].clientY - startY
      const dx = e.touches[0].clientX - startX
      if (!tracking) {
        if (dy <= 0 || scroller.scrollTop > 0 || Math.abs(dx) > Math.abs(dy)) {
          if (Math.abs(dy) > 10 || Math.abs(dx) > 10) startY = null
          return
        }
        if (dy < 6) return
        tracking = true
      }
      if (e.cancelable) e.preventDefault()
      distance = Math.min(MAX_PULL, Math.max(0, dy * RESISTANCE))
      setPull(distance)
    }

    const onEnd = () => {
      if (!tracking) { startY = null; return }
      const triggered = distance >= PULL_THRESHOLD
      reset()
      if (triggered) void onRefreshRef.current()
    }

    content.addEventListener('touchstart', onStart, { passive: true })
    content.addEventListener('touchmove', onMove, { passive: false })
    content.addEventListener('touchend', onEnd)
    content.addEventListener('touchcancel', reset)
    return () => {
      content.removeEventListener('touchstart', onStart)
      content.removeEventListener('touchmove', onMove)
      content.removeEventListener('touchend', onEnd)
      content.removeEventListener('touchcancel', reset)
    }
  }, [contentRef, enabled])

  return pull
}
