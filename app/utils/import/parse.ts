import { normalizeHeader, parseCsv, toRecords } from './csv'
import { parseGenericCsv } from './generic-csv'
import { isGoogleKeepNote, parseGoogleKeep } from './google-keep'
import { isGoogleTasks, parseGoogleTasks } from './google-tasks'
import { isICalendar, parseICalendar } from './ical'
import { isOmniFocus, parseOmniFocus } from './omnifocus'
import { isRememberTheMilk, parseRememberTheMilk } from './remember-the-milk'
import { isSkytickExport, parseSkytickExport } from './skytick'
import { parseText } from './text'
import { findTickTickHeader, parseTickTick } from './ticktick'
import { isTodoist, parseTodoist } from './todoist'
import { isZip, readZip } from './zip'
import type { ImportedList, ImportFile, ImportResult } from './types'

const SKIPPED_IN_ZIP_RE = /(?:^|\/)(?:__MACOSX|\.)|\.(?:html?|png|jpe?g|gif|webp|heic|mp4|m4a|3gp|pdf|awb)$/i
const EXTENSION_RE = /\.[^./]+$/
const LEADING_DOT_SLASH_RE = /^(?:\.\/)+/
const KEEP_NAME = 'Google Keep'

export async function parseImport(files: ImportFile[], now = new Date()): Promise<ImportResult> {
  const result: ImportResult = { lists: [], unreadable: [] }
  const keepNotes: unknown[] = []
  const keepLists: ImportedList[] = []

  async function visit(file: ImportFile, fromZip: boolean) {
    if (typeof file.data !== 'string' && isZip(file.data)) {
      try {
        for (const entry of readZip(file.data)) {
          const name = entry.name.replace(LEADING_DOT_SLASH_RE, '')
          if (SKIPPED_IN_ZIP_RE.test(name)) continue
          await visit({ name, data: await entry.bytes() }, true)
        }
      } catch {
        result.unreadable.push(file.name)
      }
      return
    }
    const text = typeof file.data === 'string' ? file.data : new TextDecoder().decode(file.data)
    let lists: ImportedList[] | undefined
    try {
      lists = readText(text, file.name, now, keepNotes)
    } catch {
      result.unreadable.push(file.name)
      return
    }
    if (lists) result.lists.push(...lists)
    else if (!fromZip) result.unreadable.push(file.name)
  }

  for (const file of files) await visit(file, false)
  for (const note of keepNotes) {
    try {
      keepLists.push(...parseGoogleKeep([note]))
    } catch {
      result.unreadable.push(KEEP_NAME)
    }
  }
  result.lists.push(...mergeKeepLists(keepLists))
  result.lists = result.lists.filter((list) => list.tasks.length || list.rules.length)

  return result
}

function mergeKeepLists(lists: ImportedList[]): ImportedList[] {
  const loose = lists.filter((list) => list.name === KEEP_NAME)
  const rest = lists.filter((list) => list.name !== KEEP_NAME)
  if (!loose.length) return rest
  return [{ ...loose[0]!, tasks: loose.flatMap((list) => list.tasks) }, ...rest]
}

function baseName(path: string): string {
  return (path.split('/').pop() ?? path).replace(EXTENSION_RE, '').replace(/[_-]+/g, ' ').trim()
}

function readText(text: string, path: string, now: Date, keepNotes: unknown[]): ImportedList[] | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const name = baseName(path)
  const extension = EXTENSION_RE.exec(path)?.[0]?.toLowerCase() ?? ''

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const lists = readJson(trimmed, keepNotes)
    if (lists || extension === '.json') return lists
  }
  if (isICalendar(trimmed)) return parseICalendar(trimmed, name)
  if (extension === '.csv' || extension === '.tsv') return readCsv(trimmed, name, now)
  if (extension && !['.txt', '.md', '.markdown', '.text'].includes(extension)) return undefined
  return parseText(trimmed, name)
}

function readJson(text: string, keepNotes: unknown[]): ImportedList[] | undefined {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return undefined
  }
  if (isSkytickExport(json)) return parseSkytickExport(json)
  if (isGoogleTasks(json)) return parseGoogleTasks(json)
  if (isRememberTheMilk(json)) return parseRememberTheMilk(json)
  if (isGoogleKeepNote(json)) {
    keepNotes.push(json)
    return []
  }
  return undefined
}

function readCsv(text: string, name: string, now: Date): ImportedList[] | undefined {
  const rows = parseCsv(text)
  const tickTickHeader = findTickTickHeader(rows)
  if (tickTickHeader >= 0) return parseTickTick(toRecords(rows, tickTickHeader))
  const header = (rows[0] ?? []).map(normalizeHeader)
  const records = toRecords(rows)
  if (isTodoist(header)) return [parseTodoist(records, name, now)]
  if (isOmniFocus(header)) return parseOmniFocus(records)
  const lists = parseGenericCsv(records, header, name)
  return lists.length ? lists : undefined
}
