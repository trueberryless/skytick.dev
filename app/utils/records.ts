export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly'
export type CollectionName = 'list' | 'todo' | 'recurrence'

export interface ListValue {
  name: string
  color?: string
  icon?: string
  order?: number
  archivedAt?: string
  deletedAt?: string
  createdAt: string
  updatedAt?: string
}

export interface TodoValue {
  list: string
  text: string
  notes?: string
  link?: string
  done: boolean
  doneAt?: string
  starred?: boolean
  parent?: string
  order?: number
  dueOn?: string
  remindAt?: string
  recurrence?: string
  occurrenceOn?: string
  deletedAt?: string
  createdAt: string
  updatedAt?: string
}

export interface RecurrenceValue {
  list: string
  text: string
  freq: Freq
  interval: number
  weekdays?: number[]
  monthDay?: number
  remindHour?: number
  startOn: string
  endOn?: string
  paused?: boolean
  lastGeneratedOn?: string
  deletedAt?: string
  createdAt: string
  updatedAt?: string
}

type Raw = Record<string, unknown>

const EPOCH = new Date(0).toISOString()
const FREQS: readonly Freq[] = ['daily', 'weekly', 'monthly', 'yearly']

function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function normalizeList(raw: unknown): ListValue {
  const r = raw as Raw
  return compact({
    name: str(r.name) ?? '',
    color: str(r.color),
    icon: str(r.icon),
    order: num(r.order),
    archivedAt: str(r.archivedAt),
    deletedAt: str(r.deletedAt),
    createdAt: str(r.createdAt) ?? EPOCH,
    updatedAt: str(r.updatedAt),
  })
}

export function normalizeTodo(raw: unknown): TodoValue {
  const r = raw as Raw
  return compact({
    list: str(r.list) ?? '',
    text: str(r.text) ?? '',
    notes: str(r.notes),
    link: str(r.link),
    done: r.done === true,
    doneAt: r.done === true ? str(r.doneAt) : undefined,
    starred: r.starred === true ? true : undefined,
    parent: str(r.parent),
    order: num(r.order),
    dueOn: str(r.dueOn),
    remindAt: str(r.remindAt),
    recurrence: str(r.recurrence),
    occurrenceOn: str(r.occurrenceOn),
    deletedAt: str(r.deletedAt),
    createdAt: str(r.createdAt) ?? EPOCH,
    updatedAt: str(r.updatedAt),
  })
}

export function normalizeRecurrence(raw: unknown): RecurrenceValue {
  const r = raw as Raw
  const freq = FREQS.find((f) => f === r.freq) ?? 'daily'
  return compact({
    list: str(r.list) ?? '',
    text: str(r.text) ?? '',
    freq,
    interval: Math.max(1, num(r.interval) ?? 1),
    weekdays: Array.isArray(r.weekdays) ? (r.weekdays as number[]) : undefined,
    monthDay: num(r.monthDay),
    remindHour: num(r.remindHour),
    startOn: str(r.startOn) ?? '',
    endOn: str(r.endOn),
    paused: r.paused === true ? true : undefined,
    lastGeneratedOn: str(r.lastGeneratedOn),
    deletedAt: str(r.deletedAt),
    createdAt: str(r.createdAt) ?? EPOCH,
    updatedAt: str(r.updatedAt),
  })
}

export const NORMALIZERS = {
  list: normalizeList,
  todo: normalizeTodo,
  recurrence: normalizeRecurrence,
} as const

let lastStamp = 0

export function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return new Date(lastStamp).toISOString()
}

export function changedAt(value: { updatedAt?: string; createdAt: string }): string {
  return value.updatedAt ?? value.createdAt
}
