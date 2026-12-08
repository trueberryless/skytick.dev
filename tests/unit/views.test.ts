import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, isViewMode, nextView, VIEWS } from '~/utils/views'

describe('VIEWS', () => {
  it('offers focus, lists and board and starts with lists', () => {
    expect(VIEWS.map((view) => view.id)).toEqual(['focus', 'lists', 'board'])
    expect(DEFAULT_VIEW).toBe('lists')
  })
})

describe('nextView', () => {
  it('cycles through the views and wraps around', () => {
    expect([nextView('focus'), nextView('lists'), nextView('board')]).toEqual(['lists', 'board', 'focus'])
  })
})

describe('isViewMode', () => {
  it('accepts only known views', () => {
    expect(VIEWS.map((view) => isViewMode(view.id))).toEqual([true, true, true])
    expect([isViewMode('auto'), isViewMode('grid'), isViewMode(3)]).toEqual([false, false, false])
  })
})
