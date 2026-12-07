import { describe, expect, it } from 'vitest'
import { isGreenish } from '~/utils/contrast'
import { DEFAULT_VIEWS, isViewMode, nextPreset, presetIndex, VIEW_PRESETS, VIEWS } from '~/utils/views'

describe('VIEW_PRESETS', () => {
  it('offers six distinct combinations and starts with lists everywhere', () => {
    expect(new Set(VIEW_PRESETS.map((p) => `${p.wide}/${p.compact}`)).size).toBe(6)
    expect(presetIndex(DEFAULT_VIEWS)).toBeGreaterThanOrEqual(0)
    expect(DEFAULT_VIEWS).toEqual({ compact: 'lists', wide: 'lists' })
  })

  it('never shows a busier layout on phones than on larger screens', () => {
    const weight = { focus: 0, lists: 1, board: 2 } as const
    expect(VIEW_PRESETS.every((p) => weight[p.compact] <= weight[p.wide])).toBe(true)
  })
})

describe('nextPreset', () => {
  it('cycles through the presets and wraps around', () => {
    let choice = VIEW_PRESETS[0]!
    const seen = []
    for (let i = 0; i < VIEW_PRESETS.length; i++) {
      choice = nextPreset(choice)
      seen.push(presetIndex(choice))
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 0])
  })

  it('continues after the matching desktop view when the combination is not a preset', () => {
    expect(nextPreset({ wide: 'focus', compact: 'board' })).toEqual({ wide: 'lists', compact: 'focus' })
  })
})

describe('isViewMode', () => {
  it('accepts only known views', () => {
    expect(VIEWS.map((view) => isViewMode(view.id))).toEqual([true, true, true])
    expect([isViewMode('auto'), isViewMode('grid'), isViewMode(3)]).toEqual([false, false, false])
  })
})

describe('isGreenish', () => {
  it('recognises green accents', () => {
    expect(['#10b981', '#22c55e', '#84cc16'].map(isGreenish)).toEqual([true, true, true])
    expect(['#3b82f6', '#f43f5e', '#64748b', '#ffffff', 'nope'].map(isGreenish)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ])
  })
})
