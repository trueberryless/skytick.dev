import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  LIST_ICON_COLUMNS,
  LIST_ICON_IDS,
  LIST_ICONS,
  iconGridStep,
  isListIcon,
  resolveListIcon,
} from '~/utils/listIcons'

describe('LIST_ICONS', () => {
  it('uses every icon once and labels each one in English', () => {
    const en = JSON.parse(readFileSync('i18n/en.json', 'utf8')) as { lists: { icons: Record<string, string> } }
    expect(new Set(Object.values(LIST_ICONS)).size).toBe(LIST_ICON_IDS.length)
    expect(Object.keys(en.lists.icons)).toEqual(LIST_ICON_IDS)
  })

  it('keeps the icons apart from the visibility and starred icons', () => {
    const icons = Object.values(LIST_ICONS) as string[]
    for (const reserved of ['i-lucide-lock', 'i-lucide-lock-open', 'i-lucide-users', 'i-lucide-star']) {
      expect(icons).not.toContain(reserved)
    }
  })
})

describe('resolveListIcon', () => {
  it('returns the icon for a known id and nothing for anything else', () => {
    expect(isListIcon('home')).toBe(true)
    expect(resolveListIcon('home')).toBe('i-lucide-house')
    expect(resolveListIcon('toString')).toBeUndefined()
    expect(resolveListIcon('unknown')).toBeUndefined()
    expect(resolveListIcon(undefined)).toBeUndefined()
  })
})

describe('iconGridStep', () => {
  it('moves along the rows in the reading direction and across them by a full row', () => {
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((key) => iconGridStep(key, false))).toEqual([
      -1,
      1,
      -LIST_ICON_COLUMNS,
      LIST_ICON_COLUMNS,
    ])
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((key) => iconGridStep(key, true))).toEqual([
      1,
      -1,
      -LIST_ICON_COLUMNS,
      LIST_ICON_COLUMNS,
    ])
    expect(iconGridStep('Enter', false)).toBeUndefined()
  })
})
