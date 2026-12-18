import { scrollBehavior } from '~/utils/motion'

export type BoardEdgeSide = 'left' | 'right'

export interface BoardEdge {
  id: number
  side: BoardEdgeSide
}

export interface BoardScroller {
  step: (pointerX: number, now: number) => void
  stop: () => void
}

export const EDGE_PX = 56
export const DWELL_MS = 1000

const MAX_STEP_PX = 14
const EDGE_INTENT_PX = 12

export function createBoardScroller(
  scroller: HTMLElement,
  onEdge: (edge: BoardEdge | null) => void,
  dragStartX?: number,
): BoardScroller {
  const style = getComputedStyle(scroller)
  const isPaged = style.scrollSnapType.startsWith('x')
  const isRtl = style.direction === 'rtl'
  let side: BoardEdgeSide | null = null
  let since = 0
  let id = 0
  let initialEdge = isPaged && dragStartX !== undefined ? edgeAt(dragStartX, scroller.getBoundingClientRect()) : null

  function edgeAt(pointerX: number, rect: DOMRect): BoardEdgeSide | null {
    return pointerX < rect.left + EDGE_PX ? 'left' : pointerX > rect.right - EDGE_PX ? 'right' : null
  }

  function enter(next: BoardEdgeSide | null, now: number) {
    if (next === side) return
    side = next
    since = now
    onEdge(next ? { id: ++id, side: next } : null)
  }

  function canScroll(towards: BoardEdgeSide): boolean {
    const fromStart = isRtl ? -scroller.scrollLeft : scroller.scrollLeft
    const towardsStart = isRtl ? towards === 'right' : towards === 'left'
    return towardsStart ? fromStart > 1 : fromStart < endLimit() - 1
  }

  function endLimit(): number {
    const max = scroller.scrollWidth - scroller.clientWidth
    const columns = scroller.querySelectorAll<HTMLElement>('[data-board-column]')
    const last = columns[columns.length - 1]
    if (!last) return max
    const start = isRtl ? scroller.clientWidth - last.offsetLeft - last.offsetWidth : last.offsetLeft
    const padding = Number.parseFloat(style.scrollPaddingInlineStart) || 0
    const limit = isPaged ? start - padding : start + last.offsetWidth + padding - scroller.clientWidth
    return Math.min(max, Math.max(0, limit))
  }

  return {
    step(pointerX, now) {
      const rect = scroller.getBoundingClientRect()
      const near = edgeAt(pointerX, rect)
      if (initialEdge && dragStartX !== undefined) {
        const towardEdge = (pointerX - dragStartX) * (initialEdge === 'right' ? 1 : -1)
        if (near === initialEdge && towardEdge < EDGE_INTENT_PX) return
        initialEdge = null
      }
      const next = near && canScroll(near) ? near : null

      if (!isPaged) {
        if (!next) return
        const fromStart = isRtl ? -scroller.scrollLeft : scroller.scrollLeft
        const overshoot = next === 'left' ? pointerX - rect.left - EDGE_PX : pointerX - rect.right + EDGE_PX
        const step = Math.max(-MAX_STEP_PX, Math.min(MAX_STEP_PX, overshoot / 4))
        const towardsEnd = isRtl ? step < 0 : step > 0
        const room = towardsEnd ? endLimit() - fromStart : fromStart
        scroller.scrollBy({ left: Math.sign(step) * Math.min(Math.abs(step), Math.max(0, room)) })
        return
      }

      enter(next, now)
      if (!next || now - since < DWELL_MS) return
      const column = scroller.querySelector<HTMLElement>('[data-board-column]')
      const gap = Number.parseFloat(style.columnGap) || 0
      const fromStart = isRtl ? -scroller.scrollLeft : scroller.scrollLeft
      const towardsEnd = isRtl ? next === 'left' : next === 'right'
      const room = towardsEnd ? endLimit() - fromStart : fromStart
      const width = Math.min((column?.offsetWidth ?? rect.width) + gap, Math.max(0, room))
      scroller.scrollBy({ left: next === 'left' ? -width : width, behavior: scrollBehavior() })
      navigator.vibrate?.(8)
      side = null
      enter(next, now)
    },
    stop() {
      enter(null, 0)
    },
  }
}
