import type { Freq } from '~/utils/records'

export type ImportSource =
  | 'csv'
  | 'google-keep'
  | 'google-tasks'
  | 'ical'
  | 'omnifocus'
  | 'remember-the-milk'
  | 'skytick'
  | 'text'
  | 'ticktick'
  | 'todoist'

export interface ImportFile {
  data: string | Uint8Array
  name: string
}

export interface ImportedRepeat {
  endOn?: string
  freq: Freq
  interval: number
  monthDay?: number
  weekdays?: number[]
}

interface ImportedOccurrence {
  on: string
  rule: number
}

export interface ImportedTask {
  children: ImportedTask[]
  createdAt?: string
  done: boolean
  doneAt?: string
  dueOn?: string
  link?: string
  notes?: string
  occurrence?: ImportedOccurrence
  remindAt?: string
  repeat?: ImportedRepeat
  starred?: boolean
  text: string
}

interface ImportedRule extends ImportedRepeat {
  lastGeneratedOn?: string
  paused?: boolean
  remindHour?: number
  startOn: string
  text: string
}

export interface ImportedList {
  icon?: string
  name: string
  rules: ImportedRule[]
  source: ImportSource
  tasks: ImportedTask[]
}

export interface ImportResult {
  lists: ImportedList[]
  unreadable: string[]
}
