import {
  cleanNotes,
  cleanText,
  createList,
  createTask,
  dayFromText,
  isoFromTime,
  isTruthy,
  splitMarkdownLink,
  toLink,
} from './values'
import type { ImportedList } from './types'

const COLUMNS = {
  done: [
    'completed',
    'done',
    'complete',
    'is completed',
    'status',
    'state',
    'date completed',
    'completed at',
    'completion date',
    'checked',
  ],
  due: [
    'due',
    'due date',
    'duedate',
    'due on',
    'deadline',
    'date',
    'due at',
    'start date',
    'fällig',
    'fälligkeitsdatum',
    'échéance',
    'vencimiento',
    'scadenza',
  ],
  link: ['link', 'url', 'website'],
  list: ['list', 'list name', 'project', 'folder', 'category', 'categories', 'group', 'section', 'tag', 'tags'],
  notes: [
    'notes',
    'note',
    'description',
    'details',
    'body',
    'comment',
    'comments',
    'notizen',
    'beschreibung',
    'notas',
    'descripción',
    'descrizione',
    'notities',
  ],
  starred: ['starred', 'flagged', 'important', 'priority', 'pinned', 'star'],
  text: [
    'title',
    'task',
    'name',
    'subject',
    'content',
    'task name',
    'todo',
    'to do',
    'item',
    'summary',
    'text',
    'titel',
    'titre',
    'titolo',
    'título',
    'titulo',
    'tytuł',
    'název',
    'название',
    'aufgabe',
    'tâche',
    'tarea',
    'attività',
    'taak',
    'uppgift',
    'opgave',
    'oppgave',
    'zadanie',
    'úkol',
    'задача',
    'tehtävä',
    'betreff',
    'sujet',
    'asunto',
    'oggetto',
    'onderwerp',
  ],
} as const
const MULTI_VALUE_COLUMNS = new Set(['categories', 'tag', 'tags'])
const HIGH_PRIORITY = new Set(['high', 'urgent', 'important', 'p1', '1', '!!!', 'yes', 'true', 'x', '✓'])
const LOCAL_DATE_RE = /^(\d{1,2})([./])(\d{1,2})[./](\d{4})/
const DONE_DATE_RE = /\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{2,4}/

export function parseGenericCsv(records: Map<string, string>[], header: string[], name: string): ImportedList[] {
  const column = (key: keyof typeof COLUMNS) => COLUMNS[key].find((candidate) => header.includes(candidate))
  const textColumn = column('text')
  if (!textColumn) return []
  const doneColumn = column('done')
  const lists = new Map<string, ImportedList>()

  for (const record of records) {
    const { link, text } = splitMarkdownLink(cleanText(record.get(textColumn)))
    if (!text) continue
    const listColumn = column('list') ?? ''
    const listValue = cleanText(record.get(listColumn))
    const listName = (MULTI_VALUE_COLUMNS.has(listColumn) ? listValue.split(/[;,]/)[0]?.trim() : listValue) || name
    const list = lists.get(listName) ?? createList(listName, 'csv')
    lists.set(listName, list)
    const doneValue = record.get(doneColumn ?? '') ?? ''
    const done = isTruthy(doneValue) || DONE_DATE_RE.test(doneValue)
    list.tasks.push(
      createTask(text, {
        done,
        doneAt: done ? isoFromTime(doneValue) : undefined,
        dueOn: dayFromText(record.get(column('due') ?? '')) ?? dayFromLocal(record.get(column('due') ?? '')),
        link: link ?? toLink(record.get(column('link') ?? '')),
        notes: cleanNotes(record.get(column('notes') ?? '')),
        starred: HIGH_PRIORITY.has((record.get(column('starred') ?? '') ?? '').trim().toLowerCase()) || undefined,
      }),
    )
  }

  return [...lists.values()]
}

function dayFromLocal(value: string | undefined): string | undefined {
  const match = LOCAL_DATE_RE.exec(value?.trim() ?? '')
  if (!match) return undefined
  const [, _first, separator, _second, year] = match
  const first = Number(_first)
  const second = Number(_second)
  const isDayFirst = first > 12 || (second <= 12 && separator === '.')
  const [month, day] = isDayFirst ? [second, first] : [first, second]
  return dayFromText(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
}
