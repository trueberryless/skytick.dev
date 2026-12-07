import { parseRrule } from './rrule'
import {
  cleanNotes,
  cleanText,
  createList,
  createTask,
  dayFromText,
  dayFromTime,
  isoFromTime,
  nestByParent,
  toLink,
} from './values'
import type { ImportedList } from './types'

const FOLD_RE = /\r?\n[ \t]/g
const LINE_RE = /^([A-Za-z0-9-]+)((?:;[^:]*)?):(.*)$/
const UTC_TIME_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/

export function isICalendar(text: string): boolean {
  return /^\s*BEGIN:VCALENDAR/i.test(text) && /BEGIN:VTODO/i.test(text)
}

export function parseICalendar(text: string, fallbackName: string): ImportedList[] {
  const lines = text.replace(FOLD_RE, '').split(/\r?\n/)
  const lists: ImportedList[] = []
  let calendarName = ''
  let todos: Map<string, Property>[] = []
  let current: Map<string, Property> | null = null
  let nested = 0

  for (const line of lines) {
    const upper = line.trim().toUpperCase()
    if (upper === 'BEGIN:VCALENDAR') {
      calendarName = ''
      todos = []
    } else if (upper === 'END:VCALENDAR') {
      if (todos.length) lists.push(toList(todos, calendarName || fallbackName))
    } else if (upper === 'BEGIN:VTODO') {
      current = new Map()
      nested = 0
    } else if (upper === 'END:VTODO') {
      if (current) todos.push(current)
      current = null
    } else if (current && upper.startsWith('BEGIN:')) {
      nested++
    } else if (current && upper.startsWith('END:')) {
      nested = Math.max(0, nested - 1)
    } else if (nested === 0) {
      const match = LINE_RE.exec(line)
      if (!match) continue
      const property: Property = { params: match[2]!.toUpperCase(), value: unescape(match[3]!) }
      const key = match[1]!.toUpperCase()
      if (current && !current.has(key)) current.set(key, property)
      else if (!current && key === 'X-WR-CALNAME') calendarName = cleanText(property.value)
    }
  }

  return lists
}

function toList(todos: Map<string, Property>[], name: string): ImportedList {
  const value = (todo: Map<string, Property>, key: string) => todo.get(key)?.value
  return createList(
    name,
    'ical',
    nestByParent(
      todos.filter((todo) => cleanText(value(todo, 'SUMMARY')) && value(todo, 'STATUS')?.toUpperCase() !== 'CANCELLED'),
      (todo) => value(todo, 'UID'),
      (todo) => {
        const related = todo.get('RELATED-TO')
        return related && !/RELTYPE=(?:CHILD|SIBLING)/.test(related.params) ? related.value : undefined
      },
      (todo) => {
        const completed = value(todo, 'COMPLETED')
        const priority = Number(value(todo, 'PRIORITY'))
        return createTask(cleanText(value(todo, 'SUMMARY')), {
          createdAt: isoFromTime(toIso(value(todo, 'CREATED'))),
          done: value(todo, 'STATUS')?.toUpperCase() === 'COMPLETED' || !!completed,
          doneAt: isoFromTime(toIso(completed)),
          dueOn: toDay(value(todo, 'DUE')),
          link: toLink(value(todo, 'URL')),
          notes: cleanNotes(value(todo, 'DESCRIPTION')),
          repeat: parseRrule(value(todo, 'RRULE')),
          starred: (priority >= 1 && priority <= 4) || undefined,
        })
      },
    ),
  )
}

function toDay(value: string | undefined): string | undefined {
  const iso = toIso(value)
  return iso === value ? dayFromText(value) : dayFromTime(iso)
}

function toIso(value: string | undefined): string | undefined {
  const match = UTC_TIME_RE.exec(value?.trim() ?? '')
  if (!match) return value
  const [, y, mo, d, h, mi, s] = match
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`
}

function unescape(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, char: string) => (char.toLowerCase() === 'n' ? '\n' : char))
}

interface Property {
  params: string
  value: string
}
