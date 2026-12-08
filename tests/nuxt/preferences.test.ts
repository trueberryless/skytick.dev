import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'

const { localeLoader } = vi.hoisted(() => ({
  localeLoader: { hold: null as Promise<void> | null, reached: null as (() => void) | null },
}))

mockNuxtImport('applyLocaleGlobally', (original: (code: string) => Promise<void>) => async (code: string) => {
  localeLoader.reached?.()
  if (localeLoader.hold) await localeLoader.hold
  return original(code)
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  localeLoader.hold = null
  localeLoader.reached = null
  vi.clearAllTimers()
  vi.useRealTimers()
})

async function setup() {
  const airspace = signIn()
  useHydrated().value = true
  const state = await inSetup(() => ({
    preferences: usePreferences(),
    meta: usePreferencesMeta(),
    accent: useAccent(),
    hideDone: useHideDone(),
    view: useView(),
    shortcuts: useShortcutsEnabled(),
    sort: useSortModes(),
    colorMode: useColorMode(),
    locale: useLocale(),
  }))
  state.preferences.baseline()
  return { airspace, ...state }
}

describe('usePreferences', () => {
  it('saves the settings of this device when the account has none yet', async () => {
    const { airspace, preferences, accent, hideDone, sort, meta } = await setup()
    accent.setAccent('#10b981')
    hideDone.value = true
    sort.setSort('list-1', 'date')
    await nextTick()
    preferences.touch()

    await preferences.sync()

    expect(airspace.vault.preferences.value).toMatchObject({
      accent: '#10b981',
      dateSortedLists: ['list-1'],
      hideDone: true,
    })
    expect(meta.value).toEqual({
      synced: true,
      updatedAt: (airspace.vault.preferences.value as { updatedAt: string }).updatedAt,
    })
  })

  it('applies newer settings from the account without saving them back', async () => {
    const { airspace, preferences, hideDone, sort, accent, meta, locale } = await setup()
    airspace.vault.preferences.value = {
      accent: '#f43f5e',
      dateSortedLists: ['groceries'],
      hideDone: true,
      locale: 'de',
      updatedAt: '2030-01-01T00:00:00.000Z',
    }

    await preferences.sync()

    expect(accent.accent.value).toBe('#f43f5e')
    expect(hideDone.value).toBe(true)
    expect(sort.sortOf('groceries')).toBe('date')
    expect(locale.current.value).toBe('de')
    expect(meta.value).toEqual({ synced: true, updatedAt: '2030-01-01T00:00:00.000Z' })
    preferences.touch()
    expect(meta.value.synced).toBe(true)
    expect(airspace.vault.preferences.put).not.toHaveBeenCalled()
    await locale.applyLocale('en')
  })

  it('keeps the theme, view and shortcuts of each device to itself', async () => {
    const { airspace, preferences, view, shortcuts, colorMode } = await setup()
    const theme = colorMode.preference
    airspace.vault.preferences.value = {
      singleKey: false,
      theme: 'dark',
      updatedAt: '2030-01-01T00:00:00.000Z',
      viewCompact: 'focus',
      viewWide: 'board',
    }

    await preferences.sync()

    expect([view.value, shortcuts.value, colorMode.preference]).toEqual(['lists', true, theme])
    view.value = 'board'
    shortcuts.value = false
    colorMode.preference = theme === 'dark' ? 'light' : 'dark'
    await nextTick()
    expect(preferences.touch()).toBe(false)
    colorMode.preference = theme
  })

  it('keeps changes made on this device when they are newer than the account', async () => {
    const { airspace, preferences, hideDone, meta } = await setup()
    airspace.vault.preferences.value = { hideDone: false, updatedAt: '2020-01-01T00:00:00.000Z' }
    hideDone.value = true
    await nextTick()
    preferences.touch()

    await preferences.sync()

    expect(airspace.vault.preferences.value).toMatchObject({ hideDone: true, updatedAt: meta.value.updatedAt })
  })

  it('only marks real changes as unsaved', async () => {
    const { preferences, meta, hideDone } = await setup()
    preferences.touch()
    expect(meta.value).toEqual({ synced: false })
    hideDone.value = true
    await nextTick()
    expect(preferences.touch()).toBe(true)
    expect(preferences.touch()).toBe(false)
    await nextTick()
    expect(meta.value.synced).toBe(false)
    expect(meta.value.updatedAt).toBeTruthy()
  })

  it('does nothing for guests', async () => {
    const preferences = await inSetup(() => usePreferences())
    await preferences.sync()
    await preferences.push()
    expect(usePreferencesMeta().value).toEqual({ synced: false })
  })

  it('logs and keeps going when the account cannot be read', async () => {
    const { airspace, preferences, meta } = await setup()
    airspace.vault.preferences.get.mockRejectedValueOnce(new Error('offline'))
    await preferences.sync()
    expect(meta.value.synced).toBe(false)
  })

  it('keeps edits made while the account settings are being applied', async () => {
    const { airspace, preferences, hideDone, meta, locale } = await setup()
    airspace.vault.preferences.value = { locale: 'de', updatedAt: '2020-01-01T00:00:00.000Z' }
    let release!: () => void
    localeLoader.hold = new Promise((resolve) => (release = resolve))
    const loading = new Promise<void>((resolve) => (localeLoader.reached = resolve))
    const applied = preferences.sync()
    await loading
    hideDone.value = true
    await nextTick()
    release()
    await applied
    await vi.waitFor(() => expect(airspace.vault.preferences.put).toHaveBeenCalled())
    expect(airspace.vault.preferences.value).toMatchObject({ hideDone: true, locale: 'de' })
    await nextTick()
    expect(meta.value.updatedAt! > '2020-01-01T00:00:00.000Z').toBe(true)
    await locale.applyLocale('en')
  })

  it('only marks the saved revision as synced', async () => {
    const { airspace, preferences, hideDone, meta } = await setup()
    let release!: () => void
    airspace.vault.preferences.put.mockImplementationOnce(
      (value: unknown) =>
        new Promise((resolve) => {
          release = () => resolve({ value } as never)
        }),
    )
    hideDone.value = true
    await nextTick()
    preferences.touch()
    const first = preferences.push()
    await vi.waitFor(() => expect(airspace.vault.preferences.put).toHaveBeenCalledTimes(1))
    hideDone.value = false
    await nextTick()
    preferences.touch()
    const second = preferences.push()
    release()
    await first
    expect(meta.value.synced).toBe(false)
    await second
    expect(airspace.vault.preferences.put).toHaveBeenCalledTimes(2)
    expect(meta.value.synced).toBe(true)
  })

  it('never lets a running save overwrite newer settings from the account', async () => {
    const { airspace, preferences, hideDone, meta } = await setup()
    let release!: () => void
    airspace.vault.preferences.put.mockImplementationOnce(
      (value: unknown) =>
        new Promise((resolve) => {
          release = () => {
            airspace.vault.preferences.value = structuredClone(value)
            resolve({} as never)
          }
        }),
    )
    hideDone.value = true
    await nextTick()
    preferences.touch()
    const saving = preferences.push()
    await vi.waitFor(() => expect(airspace.vault.preferences.put).toHaveBeenCalledTimes(1))
    const synced = preferences.sync()
    expect(airspace.vault.preferences.get).not.toHaveBeenCalled()
    release()
    await saving
    await synced
    expect(airspace.vault.preferences.get).toHaveBeenCalledTimes(1)
    expect(meta.value.synced).toBe(true)
  })
})
