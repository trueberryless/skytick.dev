import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { ACCENT_PRESETS } from '~/composables/useAccent'
import { VISIBILITY_ICONS } from '~/composables/useListNav'
import { getDb } from '~/utils/db'
import { dayKey } from '~/utils/day'
import { inSetup } from '../support/nuxt'
import { signIn } from '../support/session'
import '../support/reset'

describe('useSpacesSupport', () => {
  it('caches the answer of the pds', async () => {
    const airspace = signIn()
    const { ensure, supported } = useSpacesSupport()
    expect(await ensure()).toBe(true)
    expect(await ensure()).toBe(true)
    expect(supported.value).toBe(true)
    expect(airspace.vault.supported).toHaveBeenCalledTimes(1)
  })

  it('is unsupported without a session or when the check fails', async () => {
    expect(await useSpacesSupport().ensure()).toBe(false)
    const airspace = signIn()
    airspace.vault.supported.mockRejectedValue(new Error('x'))
    expect(await useSpacesSupport().ensure()).toBe(false)
  })
})

describe('useLocale', () => {
  it('lists locales and switches the interface language', async () => {
    const { current, dir, setLocale, applyLocale, locales } = await inSetup(() => useLocale())
    expect(locales).toHaveLength(40)
    expect(current.value).toBe('en')
    await applyLocale('ar')
    expect(current.value).toBe('ar')
    expect(dir.value).toBe('rtl')
    setLocale('xx')
    await applyLocale('xx')
    setLocale('ar')
    expect(current.value).toBe('ar')
    setLocale('en')
    await vi.waitFor(() => expect(current.value).toBe('en'))
  })
})

describe('useAccent', () => {
  it('applies the accessible variants and remembers the choice', async () => {
    const { accent, setAccent } = await inSetup(() => useAccent())
    setAccent(ACCENT_PRESETS[1].value)
    expect(accent.value).toBe(ACCENT_PRESETS[1].value)
    expect(localStorage.getItem('skytick-accent')).toBe(ACCENT_PRESETS[1].value)
    const style = document.documentElement.style
    expect(style.getPropertyValue('--accent-light')).toMatch(/^#[0-9a-f]{6}$/)
    expect(style.getPropertyValue('--accent-dark')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('previews a color without keeping it and goes back to the chosen one', async () => {
    const { accent, previewAccent, setAccent } = await inSetup(() => useAccent())
    const style = document.documentElement.style
    setAccent('#3b82f6')
    const chosen = style.getPropertyValue('--accent-light')
    previewAccent('#f43f5e')
    expect(style.getPropertyValue('--accent-light')).not.toBe(chosen)
    expect(accent.value).toBe('#3b82f6')
    expect(localStorage.getItem('skytick-accent')).toBe('#3b82f6')
    previewAccent(null)
    expect(style.getPropertyValue('--accent-light')).toBe(chosen)
  })

  it('does not persist when asked not to and ignores invalid colors', async () => {
    const { setAccent } = await inSetup(() => useAccent())
    const style = document.documentElement.style
    style.removeProperty('--accent-light')
    setAccent('#10b981', false)
    expect(localStorage.getItem('skytick-accent')).toBeNull()
    const applied = style.getPropertyValue('--accent-light')
    setAccent('not-a-color', false)
    expect(style.getPropertyValue('--accent-light')).toBe(applied)
  })

  it('restores the stored accent and falls back to the current one', async () => {
    localStorage.setItem('skytick-accent', '#f43f5e')
    const { accent, restoreAccent } = await inSetup(() => useAccent())
    restoreAccent()
    expect(accent.value).toBe('#f43f5e')
    localStorage.removeItem('skytick-accent')
    restoreAccent()
    expect(accent.value).toBe('#f43f5e')
  })

  it('survives unavailable storage', async () => {
    const { accent, setAccent, restoreAccent } = await inSetup(() => useAccent())
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    setAccent('#06b6d4')
    restoreAccent()
    expect(accent.value).toBe('#06b6d4')
  })
})

describe('useAdaptive', () => {
  it('reveals hints as the app is used and remembers dismissals', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const adaptive = await inSetup(() => useAdaptive())
    expect(adaptive.flags.value.listSwitcher).toBe(false)
    await todos.addList('Second')
    expect(adaptive.flags.value.listSwitcher).toBe(true)
    await todos.addTodo('rule', { rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    expect(adaptive.flags.value.recurringSection).toBe(true)

    for (const text of ['a', 'b', 'c']) await todos.addTodo(text)
    expect(adaptive.flags.value.shortcutHint).toBe(true)
    adaptive.dismiss('shortcuts')
    adaptive.dismiss('shortcuts')
    expect(adaptive.flags.value.shortcutHint).toBe(false)
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('skytick-dismissed-hints')!)).toEqual(['shortcuts']))
  })
})

describe('useExport', () => {
  it('exports lists, tasks and recurrences with their keys', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('Water plants', { rule: { freq: 'daily', interval: 1, startOn: dayKey(new Date()) } })
    const data = await useExport().build()
    expect(data).toMatchObject({ app: 'skytick', version: 1 })
    expect(data.lists).toHaveLength(1)
    expect(data.recurrences).toHaveLength(1)
    expect(data.todos[0]).toMatchObject({ rkey: expect.any(String), text: 'Water plants' })
    expect(data.todos).toHaveLength((await getDb().todos.count()) || 0)
  })

  it('downloads a dated json file and releases the object url', async () => {
    const created: Blob[] = []
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob: Blob) => (created.push(blob), 'blob:test'),
      revokeObjectURL: vi.fn(),
    })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      await useExport().download()
      expect(click).toHaveBeenCalledOnce()
      expect(created[0]!.type).toBe('application/json')
      expect(JSON.parse(await created[0]!.text())).toMatchObject({ app: 'skytick' })
      await vi.advanceTimersByTimeAsync(1000)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('useInstallApp', () => {
  function offerPrompt(outcome: 'accepted' | 'dismissed' = 'accepted') {
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: vi.fn(async () => undefined),
      userChoice: Promise.resolve({ outcome }),
    })
    useInstallPrompt().value = event
    return event
  }

  it('offers manual steps on iOS and hides the banner once dismissed', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')
    const install = await inSetup(() => useInstallApp())
    expect(install.needsIosSteps.value).toBe(true)
    expect(install.available.value).toBe(true)
    expect(install.showBanner.value).toBe(true)
    install.dismiss()
    expect(install.showBanner.value).toBe(false)
    expect(localStorage.getItem('skytick-install-dismissed')).toBeTruthy()
    expect(await install.install()).toBe(false)
  })

  it('detects an iPad that reports itself as a Mac', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)')
    vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(5)
    expect((await inSetup(() => useInstallApp())).needsIosSteps.value).toBe(true)
  })

  it('prompts through the browser once and reports the outcome', async () => {
    const accepted = offerPrompt('accepted')
    const install = await inSetup(() => useInstallApp())
    expect(install.canPrompt.value).toBe(true)
    expect(install.installed.value).toBe(false)
    expect(await install.install()).toBe(true)
    expect(accepted.prompt).toHaveBeenCalledOnce()
    expect(install.canPrompt.value).toBe(false)
    expect(await install.install()).toBe(false)

    offerPrompt('dismissed')
    expect(await install.install()).toBe(false)
  })

  it('reports an installed app and offers nothing', async () => {
    offerPrompt()
    useState('skytick-install-done').value = true
    const install = await inSetup(() => useInstallApp())
    expect(install.installed.value).toBe(true)
    expect(install.available.value).toBe(false)
  })

  it('treats a standalone display mode as installed', async () => {
    offerPrompt()
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const install = await inSetup(() => useInstallApp())
    expect(install.installed.value).toBe(true)
  })

  it('treats a recently dismissed prompt as dismissed and an old one as expired', async () => {
    offerPrompt()
    localStorage.setItem('skytick-install-dismissed', String(Date.now()))
    expect((await inSetup(() => useInstallApp())).showBanner.value).toBe(false)
    clearNuxtState()
    offerPrompt()
    localStorage.setItem('skytick-install-dismissed', String(Date.now() - 30 * 24 * 60 * 60 * 1000))
    expect((await inSetup(() => useInstallApp())).showBanner.value).toBe(true)
  })

  it('shows the banner when storage is unavailable and survives failed writes', async () => {
    offerPrompt()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const install = await inSetup(() => useInstallApp())
    expect(install.showBanner.value).toBe(true)
    install.dismiss()
    expect(install.showBanner.value).toBe(false)
  })
})

describe('useHideDone', () => {
  it('shares one persisted flag between callers', async () => {
    const a = useHideDone()
    const b = useHideDone()
    a.value = true
    await nextTick()
    expect(b.value).toBe(true)
    a.value = false
  })
})

describe('useListNav', () => {
  it('lists the starred view and every list with its open task count', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.addTodo('One', { starred: true })
    const parent = (await todos.addTodo('Two'))!
    await todos.addTodo('Child', { parent })
    const nav = await inSetup(() => useListNav())
    expect(nav.starred.value).toMatchObject({ id: 'starred', count: 1, icon: 'i-lucide-star' })
    expect(nav.items.value).toEqual([{ id: todos.activeListId.value, name: 'Tasks', count: 2, icon: 'i-lucide-lock' }])
  })

  it('counts a starred subtask of a starred parent once', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const parent = (await todos.addTodo('Parent', { starred: true }))!
    await todos.addTodo('Child', { parent, starred: true })
    await todos.addTodo('Loose', { starred: true })
    const nav = await inSetup(() => useListNav())
    expect(nav.starred.value.count).toBe(2)
  })

  it('counts a starred task below a starred subtask on its own', async () => {
    signIn()
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const parent = (await todos.addTodo('Parent', { starred: true }))!
    const child = (await todos.addTodo('Child', { parent, starred: true }))!
    await todos.addTodo('Grandchild', { parent: child, starred: true })
    const nav = await inSetup(() => useListNav())
    expect(nav.starred.value.count).toBe(2)
  })

  it('fills the starred icon while the starred view is open', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    const nav = await inSetup(() => useListNav())
    nav.setActiveList('starred')
    expect(nav.starred.value.icon).toBe('i-skytick-star-filled')
  })

  it('shows a chosen list icon instead of the visibility icon', async () => {
    const todos = await inSetup(() => useTodos())
    await todos.load()
    await todos.setListIcon(todos.activeListId.value, 'pets')
    const nav = await inSetup(() => useListNav())
    expect(nav.items.value[0]!.icon).toBe('i-lucide-paw-print')
  })

  it('pairs the private lock with an open lock for public lists', () => {
    expect(VISIBILITY_ICONS).toMatchObject({ private: 'i-lucide-lock', public: 'i-lucide-lock-open' })
  })
})

describe('useTaskView', () => {
  it('remembers the sort mode per list', async () => {
    const { sortOf, setSort } = await inSetup(() => useSortModes())
    expect(sortOf('a')).toBe('manual')
    setSort('a', 'date')
    expect(sortOf('a')).toBe('date')
    expect(sortOf('b')).toBe('manual')
  })

  it('keeps the open details, share dialog and collapsed sections', async () => {
    expect(useTaskDetails().value).toBeNull()
    expect(useShareDialog().value).toBeNull()
    const collapsed = await inSetup(() => useCollapsed())
    collapsed.value = { 'done:a': false }
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem('skytick-collapsed')!)).toEqual({ 'done:a': false }))
  })
})

describe('useProfiles', () => {
  it('loads missing profiles once and remembers picked ones', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ profiles: [{ did: 'did:plc:a', handle: 'a.test' }] }),
    }))
    vi.stubGlobal('fetch', fetch)
    const profiles = useProfiles()
    await profiles.load(['did:plc:a', 'did:plc:a'])
    await profiles.load(['did:plc:a'])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(profiles.profileOf('did:plc:a')).toEqual({ did: 'did:plc:a', handle: 'a.test' })
    profiles.remember({ did: 'did:plc:b', handle: 'b.test' })
    expect(profiles.profileOf('did:plc:b')?.handle).toBe('b.test')
  })

  it('ignores failed lookups', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    )
    const profiles = useProfiles()
    await profiles.load(['did:plc:z'])
    expect(profiles.profileOf('did:plc:z')).toBeUndefined()
  })
})
