import { cleanNotes, cleanText, createList, createTask, dayFromText, isoFromTime, isTruthy } from './values'
import type { ImportedList, ImportedTask } from './types'

const INBOX = 'Inbox'

export function isOmniFocus(header: string[]): boolean {
  return header.includes('task id') && header.includes('type') && header.includes('name')
}

export function parseOmniFocus(records: Map<string, string>[]): ImportedList[] {
  const lists = new Map<string, ImportedList>()
  const tops = new Map<string, ImportedTask>()
  for (const record of records) {
    const type = record.get('type')?.toLowerCase()
    const name = cleanText(record.get('name'))
    const status = record.get('status')?.toLowerCase() ?? ''
    if (!name || type === 'context' || status === 'dropped') continue
    if (type === 'project') {
      if (!lists.has(name)) lists.set(name, createList(name, 'omnifocus'))
      continue
    }
    const project = cleanText(record.get('project')) || INBOX
    const list = lists.get(project) ?? createList(project, 'omnifocus')
    lists.set(project, list)
    const completed = record.get('completion date')
    const task = createTask(name, {
      done: !!completed || status === 'completed',
      doneAt: isoFromTime(completed),
      dueOn: dayFromText(record.get('due date')),
      notes: cleanNotes(record.get('notes')),
      starred: isTruthy(record.get('flagged')) || undefined,
    })
    const id = record.get('task id') ?? ''
    const top = [...tops.entries()].find(([key]) => id.startsWith(`${key}.`))?.[1]
    if (top) {
      top.children.push(task)
      continue
    }
    tops.set(id, task)
    list.tasks.push(task)
  }
  return [...lists.values()].filter((list) => list.tasks.length)
}
