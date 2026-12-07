import { dayKey } from '~/utils/day'
import type { ImportedList, ImportedTask, ImportSource } from './types'

const DAY_PREFIX_RE = /^(\d{4})-?(\d{2})-?(\d{2})/
const LINK_RE = /^https?:\/\/\S+$/i
const MARKDOWN_LINK_RE = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/
const WHITESPACE_RE = /\s+/g
const TRUE_RE = /^(?:true|yes|y|1|x|✓|✔|done|completed?|finished)$/i

export function createTask(text: string, fields: Partial<ImportedTask> = {}): ImportedTask {
  return { children: [], done: false, ...fields, text }
}

export function createList(name: string, source: ImportSource, tasks: ImportedTask[] = []): ImportedList {
  return { name, rules: [], source, tasks }
}

export function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(WHITESPACE_RE, ' ').trim() : ''
}

export function cleanNotes(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const notes = value.replace(/\r\n?/g, '\n').trim()
  return notes || undefined
}

export function toLink(value: unknown): string | undefined {
  const link = cleanText(value)
  return LINK_RE.test(link) ? link : undefined
}

export function splitMarkdownLink(text: string): { link?: string; text: string } {
  const match = MARKDOWN_LINK_RE.exec(text)
  return match ? { text: match[1]!.trim(), link: match[2]! } : { text }
}

export function isTruthy(value: unknown): boolean {
  if (value === true) return true
  return typeof value === 'string' && TRUE_RE.test(value.trim())
}

export function dayFromText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = DAY_PREFIX_RE.exec(value.trim())
  if (!match) return undefined
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  if (date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return undefined
  return `${year}-${month}-${day}`
}

export function dayFromTime(value: unknown, timeZone?: string): string | undefined {
  const time = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Date.parse(value) : NaN
  if (!Number.isFinite(time)) return undefined
  const date = new Date(time)
  if (!timeZone) return dayKey(date)
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
      date,
    )
  } catch {
    return dayKey(date)
  }
}

export function isoFromTime(value: unknown): string | undefined {
  const time = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Date.parse(value) : NaN
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined
}

export function nestByParent<T>(
  items: T[],
  idOf: (item: T) => string | undefined,
  parentOf: (item: T) => string | undefined,
  toTask: (item: T) => ImportedTask,
): ImportedTask[] {
  const ids = new Set(items.map(idOf).filter((id): id is string => !!id))
  const childrenOf = new Map<string, T[]>()
  const roots: T[] = []
  for (const item of items) {
    const parent = parentOf(item)
    if (parent && ids.has(parent) && parent !== idOf(item))
      childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), item])
    else roots.push(item)
  }

  const placed = new Set<T>()
  const tasks: ImportedTask[] = []
  for (const root of [...roots, ...items]) {
    if (placed.has(root)) continue
    placed.add(root)
    const task = toTask(root)
    const queue = [...(childrenOf.get(idOf(root) ?? '') ?? [])]
    while (queue.length) {
      const item = queue.shift()!
      if (placed.has(item)) continue
      placed.add(item)
      task.children.push(toTask(item))
      queue.unshift(...(childrenOf.get(idOf(item) ?? '') ?? []))
    }
    tasks.push(task)
  }

  return tasks
}
