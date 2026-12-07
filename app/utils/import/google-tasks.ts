import { cleanNotes, cleanText, createList, createTask, dayFromText, isoFromTime, nestByParent, toLink } from './values'
import type { ImportedList } from './types'

export function isGoogleTasks(json: unknown): boolean {
  return (json as GoogleTaskLists | null)?.kind === 'tasks#taskLists'
}

export function parseGoogleTasks(json: unknown): ImportedList[] {
  const { items = [] } = json as GoogleTaskLists
  return items.map((list) => {
    const tasks = (list.items ?? [])
      .filter((task) => !task.deleted && cleanText(task.title))
      .sort((a, b) => (a.position ?? '').localeCompare(b.position ?? ''))
    return createList(
      cleanText(list.title) || 'Google Tasks',
      'google-tasks',
      nestByParent(
        tasks,
        (task) => task.id,
        (task) => task.parent,
        (task) =>
          createTask(cleanText(task.title), {
            createdAt: isoFromTime(task.created),
            done: task.status === 'completed',
            doneAt: isoFromTime(task.completed),
            dueOn: dayFromText(task.due),
            link: task.links?.map((l) => toLink(l.link)).find(Boolean),
            notes: cleanNotes(task.notes),
          }),
      ),
    )
  })
}

interface GoogleTaskLists {
  items?: { items?: GoogleTask[]; title?: string }[]
  kind: string
}

interface GoogleTask {
  completed?: string
  created?: string
  deleted?: boolean
  due?: string
  id?: string
  links?: { link?: string }[]
  notes?: string
  parent?: string
  position?: string
  status?: string
  title?: string
}
