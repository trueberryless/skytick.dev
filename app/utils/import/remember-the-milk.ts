import { parseRrule } from './rrule'
import { cleanNotes, cleanText, createList, createTask, dayFromTime, isoFromTime, nestByParent, toLink } from './values'
import type { ImportedList } from './types'

export function isRememberTheMilk(json: unknown): boolean {
  const data = json as RtmExport | null
  return Array.isArray(data?.tasks) && Array.isArray(data?.lists) && data.tasks.some((task) => 'list_id' in task)
}

export function parseRememberTheMilk(json: unknown): ImportedList[] {
  const { lists = [], notes = [], tasks = [] } = json as RtmExport
  const notesBySeries = new Map<string, string[]>()
  for (const note of notes) {
    const body = [cleanText(note.title), cleanNotes(note.content)].filter(Boolean).join('\n')
    if (note.series_id && body) notesBySeries.set(note.series_id, [...(notesBySeries.get(note.series_id) ?? []), body])
  }

  return lists
    .map((list) => {
      const own = tasks.filter((task) => task.list_id === list.id && !task.date_trashed && !task.date_deleted)
      return createList(
        cleanText(list.name) || 'Remember The Milk',
        'remember-the-milk',
        nestByParent(
          own,
          (task) => task.series_id ?? task.id,
          (task) => task.parent_id,
          (task) =>
            createTask(cleanText(task.name), {
              createdAt: isoFromTime(task.date_created),
              done: !!task.date_completed,
              doneAt: isoFromTime(task.date_completed),
              dueOn: dayFromTime(task.date_due),
              link: toLink(task.url),
              notes: notesBySeries.get(task.series_id ?? '')?.join('\n\n'),
              repeat: parseRrule(task.repeat),
              starred: task.priority === 'P1' || undefined,
            }),
        ).filter((task) => task.text),
      )
    })
    .filter((list) => list.tasks.length)
}

interface RtmExport {
  lists?: { id: string; name?: string }[]
  notes?: { content?: string; series_id?: string; title?: string }[]
  tasks?: RtmTask[]
}

interface RtmTask {
  date_completed?: number
  date_created?: number
  date_deleted?: number
  date_due?: number
  date_trashed?: number
  id?: string
  list_id: string
  name?: string
  parent_id?: string
  priority?: string
  repeat?: string
  series_id?: string
  url?: string
}
