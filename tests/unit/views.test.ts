import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOARD_COLUMNS,
  DEFAULT_VIEW,
  isViewMode,
  MAX_BOARD_COLUMNS,
  nextView,
  toBoardColumns,
  VIEWS,
} from '~/utils/views'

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

describe('toBoardColumns', () => {
  it('reads a column count from a number or a cookie string', () => {
    expect([toBoardColumns(1), toBoardColumns(5), toBoardColumns('4')]).toEqual([1, 5, 4])
  })

  it('caps large counts and falls back for anything else', () => {
    expect(toBoardColumns(40)).toBe(MAX_BOARD_COLUMNS)
    expect([toBoardColumns(0), toBoardColumns(2.5), toBoardColumns('many'), toBoardColumns(undefined)]).toEqual([
      DEFAULT_BOARD_COLUMNS,
      DEFAULT_BOARD_COLUMNS,
      DEFAULT_BOARD_COLUMNS,
      DEFAULT_BOARD_COLUMNS,
    ])
  })
})
