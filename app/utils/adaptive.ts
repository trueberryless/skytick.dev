export interface AdaptiveInput {
  lists: number
  rules: number
  todos: number
  created: number
  loggedIn: boolean
  dismissed: readonly string[]
}

export interface AdaptiveFlags {
  listSwitcher: boolean
  recurringSection: boolean
  repeatHint: boolean
  shortcutHint: boolean
  signInPrompt: boolean
}

export const SHORTCUT_HINT_AFTER = 3
export const REPEAT_HINT_AFTER = 2
export const SIGN_IN_PROMPT_AFTER = 5

export function adaptiveFlags(input: AdaptiveInput): AdaptiveFlags {
  const open = (id: string) => !input.dismissed.includes(id)
  return {
    listSwitcher: input.lists > 1,
    recurringSection: input.rules > 0,
    repeatHint: input.created >= REPEAT_HINT_AFTER && input.rules === 0 && open('repeat'),
    shortcutHint: input.created >= SHORTCUT_HINT_AFTER && open('shortcuts'),
    signInPrompt: !input.loggedIn && input.created >= SIGN_IN_PROMPT_AFTER && open('signin'),
  }
}
