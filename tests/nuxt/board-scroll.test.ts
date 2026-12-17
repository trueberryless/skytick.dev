import { describe, expect, it, vi } from 'vitest'
import type { BoardEdge } from '~/utils/board-scroll'
import { createBoardScroller, DWELL_MS, EDGE_PX } from '~/utils/board-scroll'

function scroller(snap: boolean) {
  const element = document.createElement('div')
  element.style.scrollSnapType = snap ? 'x mandatory' : 'none'
  const column = document.createElement('section')
  column.dataset.boardColumn = 'a'
  element.append(column)
  document.body.append(element)
  Object.defineProperty(element, 'scrollWidth', { value: 1000 })
  Object.defineProperty(element, 'clientWidth', { value: 300 })
  Object.defineProperty(column, 'offsetWidth', { value: 280 })
  Object.defineProperty(column, 'offsetLeft', { value: 700 })
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 300 } as DOMRect)
  element.scrollBy = vi.fn() as never
  return element
}

describe('createBoardScroller', () => {
  it('pages one column at a time after waiting at the edge on phones', () => {
    const element = scroller(true)
    const edges: (BoardEdge | null)[] = []
    const pager = createBoardScroller(element, (edge) => edges.push(edge))

    pager.step(300 - EDGE_PX / 2, 0)
    pager.step(300 - EDGE_PX / 2, DWELL_MS - 1)
    expect(element.scrollBy).not.toHaveBeenCalled()
    pager.step(300 - EDGE_PX / 2, DWELL_MS)
    expect(element.scrollBy).toHaveBeenCalledWith({ left: 280, behavior: 'smooth' })
    pager.step(150, DWELL_MS + 10)
    pager.stop()

    expect(edges.map((edge) => edge?.side ?? null)).toEqual(['right', 'right', null])
  })

  it('waits for horizontal intent before paging a drag that starts at the edge', () => {
    const element = scroller(true)
    const onEdge = vi.fn()
    const startX = 270
    const pager = createBoardScroller(element, onEdge, startX)

    pager.step(startX, 0)
    pager.step(startX + 3, DWELL_MS * 2)
    expect(onEdge).not.toHaveBeenCalled()
    expect(element.scrollBy).not.toHaveBeenCalled()

    pager.step(startX + 16, DWELL_MS * 2 + 1)
    expect(onEdge).toHaveBeenCalledWith({ id: 1, side: 'right' })
    expect(element.scrollBy).not.toHaveBeenCalled()
    pager.step(startX + 16, DWELL_MS * 3 + 1)
    expect(element.scrollBy).toHaveBeenCalledWith({ left: 280, behavior: 'smooth' })
  })

  it('does not wait at an edge it cannot scroll past', () => {
    const element = scroller(true)
    const onEdge = vi.fn()
    const pager = createBoardScroller(element, onEdge)
    pager.step(EDGE_PX / 2, 0)
    pager.step(EDGE_PX / 2, DWELL_MS * 2)
    expect(onEdge).not.toHaveBeenCalled()
    expect(element.scrollBy).not.toHaveBeenCalled()
  })

  it('scrolls continuously on larger screens', () => {
    const element = scroller(false)
    const onEdge = vi.fn()
    const pager = createBoardScroller(element, onEdge)
    pager.step(299, 0)
    pager.step(10, 0)
    expect(element.scrollBy).toHaveBeenCalledTimes(1)
    expect(onEdge).not.toHaveBeenCalled()
  })

  it('never pages past the last list on phones', () => {
    const element = scroller(true)
    Object.defineProperty(element, 'scrollLeft', { value: 700 })
    const onEdge = vi.fn()
    const pager = createBoardScroller(element, onEdge)
    pager.step(300 - EDGE_PX / 2, 0)
    pager.step(300 - EDGE_PX / 2, DWELL_MS * 2)
    expect(onEdge).not.toHaveBeenCalled()
    expect(element.scrollBy).not.toHaveBeenCalled()
  })

  it('stops paging exactly at the last list', () => {
    const element = scroller(true)
    Object.defineProperty(element, 'scrollLeft', { value: 500 })
    const pager = createBoardScroller(element, vi.fn())
    pager.step(300 - EDGE_PX / 2, 0)
    pager.step(300 - EDGE_PX / 2, DWELL_MS)
    expect(element.scrollBy).toHaveBeenCalledWith({ left: 200, behavior: 'smooth' })
  })
})
