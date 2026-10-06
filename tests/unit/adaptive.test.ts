import { describe, expect, it } from 'vitest'
import { adaptiveFlags, type AdaptiveInput } from '~/utils/adaptive'

const fresh: AdaptiveInput = { lists: 1, rules: 0, todos: 0, created: 0, loggedIn: false, dismissed: [] }

describe('adaptiveFlags', () => {
  it('shows nothing extra to a brand new user', () => {
    expect(adaptiveFlags(fresh)).toEqual({
      listSwitcher: false,
      recurringSection: false,
      repeatHint: false,
      shortcutHint: false,
      signInPrompt: false,
    })
  })

  it('reveals the list switcher from the second list', () => {
    expect(adaptiveFlags({ ...fresh, lists: 2 }).listSwitcher).toBe(true)
  })

  it('reveals the recurring section once a rule exists and stops hinting about repeats', () => {
    const flags = adaptiveFlags({ ...fresh, rules: 1, created: 5 })
    expect(flags.recurringSection).toBe(true)
    expect(flags.repeatHint).toBe(false)
  })

  it('introduces repeating, shortcuts and sign-in step by step', () => {
    expect(adaptiveFlags({ ...fresh, created: 2 }).repeatHint).toBe(true)
    expect(adaptiveFlags({ ...fresh, created: 3 }).shortcutHint).toBe(true)
    expect(adaptiveFlags({ ...fresh, created: 5 }).signInPrompt).toBe(true)
  })

  it('never nags a signed-in user to sign in', () => {
    expect(adaptiveFlags({ ...fresh, created: 50, loggedIn: true }).signInPrompt).toBe(false)
  })

  it('respects dismissed hints', () => {
    const flags = adaptiveFlags({ ...fresh, created: 9, dismissed: ['repeat', 'shortcuts', 'signin'] })
    expect(flags.repeatHint).toBe(false)
    expect(flags.shortcutHint).toBe(false)
    expect(flags.signInPrompt).toBe(false)
  })
})
