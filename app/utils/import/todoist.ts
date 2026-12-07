import { parseEnglishDay, parseEnglishRepeat } from './english-dates'
import { cleanNotes, cleanText, createList, createTask, dayFromText, splitMarkdownLink } from './values'
import type { ImportedList, ImportedTask } from './types'

const UNCOMPLETABLE_RE = /^\*\s+/

export function isTodoist(header: string[]): boolean {
  return header.includes('type') && header.includes('content') && header.includes('indent')
}

export function parseTodoist(records: Map<string, string>[], name: string, now: Date): ImportedList {
  const tasks: ImportedTask[] = []
  let parent: ImportedTask | undefined
  for (const record of records) {
    if (record.get('type') !== 'task') continue
    const { link, text } = splitMarkdownLink(cleanText(record.get('content')).replace(UNCOMPLETABLE_RE, ''))
    if (!text) continue
    const date = record.get('date') ?? ''
    const repeat = parseEnglishRepeat(date, now)
    const task = createTask(text, {
      dueOn: repeat ? undefined : (dayFromText(date) ?? parseEnglishDay(date, now)),
      link,
      notes: cleanNotes(record.get('description')),
      repeat,
      starred: record.get('priority') === '1' || undefined,
    })
    if (Number(record.get('indent') ?? 1) > 1 && parent) {
      parent.children.push(task)
      continue
    }
    tasks.push(task)
    parent = task
  }
  return createList(name || 'Todoist', 'todoist', tasks)
}
