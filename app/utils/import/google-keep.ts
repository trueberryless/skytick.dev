import { cleanNotes, cleanText, createList, createTask, isoFromTime, toLink } from './values'
import type { ImportedList, ImportedTask } from './types'

const KEEP_LIST_NAME = 'Google Keep'

export function isGoogleKeepNote(json: unknown): boolean {
  const note = json as KeepNote | null
  return (
    !!note &&
    typeof note === 'object' &&
    'userEditedTimestampUsec' in note &&
    ('listContent' in note || 'textContent' in note)
  )
}

export function parseGoogleKeep(notes: unknown[]): ImportedList[] {
  const lists: ImportedList[] = []
  const loose: ImportedTask[] = []
  for (const note of notes as KeepNote[]) {
    if (note.isTrashed) continue
    const title = cleanText(note.title)
    const createdAt = isoFromTime(Number(note.createdTimestampUsec) / 1000)
    const link = note.annotations?.map((a) => toLink(a.url)).find(Boolean)
    if (note.listContent?.length) {
      const tasks = note.listContent
        .filter((item) => cleanText(item.text))
        .map((item) => createTask(cleanText(item.text), { createdAt, done: item.isChecked === true }))
      lists.push(createList(title || KEEP_LIST_NAME, 'google-keep', tasks))
      continue
    }
    const body = cleanNotes(note.textContent)
    const text = title || cleanText(body?.split('\n')[0])
    if (!text) continue
    loose.push(
      createTask(text, {
        createdAt,
        link,
        notes: title ? body : cleanNotes(body?.split('\n').slice(1).join('\n')),
        starred: note.isPinned === true || undefined,
      }),
    )
  }
  if (loose.length) lists.unshift(createList(KEEP_LIST_NAME, 'google-keep', loose))
  return lists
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
