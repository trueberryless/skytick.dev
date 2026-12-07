import { cleanNotes, cleanText, createList, createTask, isoFromTime, toLink } from './values'
import type { ImportedList, ImportedTask } from './types'

export const KEEP_LIST_NAME = 'Google Keep'

export function isGoogleKeepNote(json: unknown): boolean {
  const note = json as KeepNote | null
  return (
    !!note &&
    typeof note === 'object' &&
    'userEditedTimestampUsec' in note &&
    ('listContent' in note || 'textContent' in note)
  )
}

export function parseKeepNote(raw: unknown): KeepResult | undefined {
  const note = raw as KeepNote
  if (note.isTrashed) return undefined
  const title = cleanText(note.title)
  const createdAt = isoFromTime(Number(note.createdTimestampUsec) / 1000)
  if (note.listContent?.length) {
    const tasks = note.listContent
      .filter((item) => cleanText(item.text))
      .map((item) => createTask(cleanText(item.text), { createdAt, done: item.isChecked === true }))
    return { checklist: createList(title || KEEP_LIST_NAME, 'google-keep', tasks) }
  }
  const body = cleanNotes(note.textContent)
  const text = title || cleanText(body?.split('\n')[0])
  if (!text) return undefined
  return {
    task: createTask(text, {
      createdAt,
      link: note.annotations?.map((a) => toLink(a.url)).find(Boolean),
      notes: title ? body : cleanNotes(body?.split('\n').slice(1).join('\n')),
      starred: note.isPinned === true || undefined,
    }),
  }
}

export function looseKeepList(tasks: ImportedTask[]): ImportedList {
  return createList(KEEP_LIST_NAME, 'google-keep', tasks)
}

interface KeepResult {
  checklist?: ImportedList
  task?: ImportedTask
}

interface KeepNote {
  annotations?: { url?: string }[]
  createdTimestampUsec?: number | string
  isPinned?: boolean
  isTrashed?: boolean
  listContent?: { isChecked?: boolean; text?: string }[]
  textContent?: string
  title?: string
}
