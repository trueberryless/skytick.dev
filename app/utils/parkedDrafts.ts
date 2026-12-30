import type { AddTodoOptions } from '~/composables/useTodos'

export interface ParkedDraft {
  options: AddTodoOptions
  text: string
}

const PREFIX = 'skytick-draft:'

export function parkDraft(id: string, draft: ParkedDraft): boolean {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

export function unparkDraft(id: string): boolean {
  const parked = localStorage.getItem(PREFIX + id) !== null
  localStorage.removeItem(PREFIX + id)
  return parked
}

export function takeParkedDrafts(isWanted: (draft: ParkedDraft) => boolean): ParkedDraft[] {
  const taken: ParkedDraft[] = []
  for (const key of parkedKeys()) {
    const draft = parseDraft(localStorage.getItem(key))
    if (draft && !isWanted(draft)) continue
    localStorage.removeItem(key)
    if (draft) taken.push(draft)
  }
  return taken
}

function parkedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((name) => name.startsWith(PREFIX))
  } catch {
    return []
  }
}

function parseDraft(raw: string | null): ParkedDraft | null {
  try {
    const parsed = JSON.parse(raw ?? '') as Partial<ParkedDraft> | null
    if (typeof parsed?.text !== 'string' || !parsed.options?.listId) return null
    return { options: parsed.options, text: parsed.text }
  } catch {
    return null
  }
}
