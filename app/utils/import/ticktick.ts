import { parseRrule } from './rrule'
import { cleanNotes, cleanText, createList, createTask, dayFromTime, isoFromTime, nestByParent } from './values'
import type { ImportedList, ImportedTask } from './types'

const CHECKLIST_ITEM_RE = /^\s*([▫▪☐☑✓✔]|-\s\[[ xX]\])\s*(.*)$/
const DONE_MARKS = new Set(['▪', '☑', '✓', '✔', '- [x]', '- [X]'])

export function findTickTickHeader(rows: string[][]): number {
  return rows.findIndex((row) => {
    const cells = new Set(row.map((cell) => cell.trim()))
    return cells.has('List Name') && cells.has('Title') && cells.has('Status')
  })
}

export function parseTickTick(records: Map<string, string>[]): ImportedList[] {
  const byList = new Map<string, Map<string, string>[]>()
  const sorted = [...records].sort((a, b) => Number(a.get('order') || 0) - Number(b.get('order') || 0))
  for (const record of sorted) {
    if (!cleanText(record.get('title'))) continue
    const name = cleanText(record.get('list name')) || 'TickTick'
    const rows = byList.get(name)
    if (rows) rows.push(record)
    else byList.set(name, [record])
  }

  return [...byList].map(([name, rows]) =>
    createList(
      name,
      'ticktick',
      nestByParent(
        rows,
        (row) => row.get('taskid'),
        (row) => row.get('parentid'),
        (row) => toTask(row),
      ),
    ),
  )
}

function toTask(row: Map<string, string>): ImportedTask {
  const status = row.get('status')
  const timeZone = row.get('timezone') || undefined
  const content = cleanNotes(row.get('content'))
  const isChecklist = row.get('kind') === 'CHECKLIST' || row.get('is check list') === 'Y'
  const items = isChecklist ? parseChecklist(content) : []
  return createTask(cleanText(row.get('title')), {
    children: items,
    createdAt: isoFromTime(row.get('created time')),
    done: status === '1' || status === '2' || status === '-1',
    doneAt: isoFromTime(row.get('completed time')),
    dueOn: dayFromTime(row.get('due date'), timeZone),
    notes: items.length ? undefined : content,
    repeat: parseRrule(row.get('repeat')),
    starred: row.get('priority') === '5' || undefined,
  })
}

function parseChecklist(content: string | undefined): ImportedTask[] {
  const items: ImportedTask[] = []
  for (const line of content?.split('\n') ?? []) {
    const match = CHECKLIST_ITEM_RE.exec(line)
    const text = cleanText(match?.[2])
    if (match && text) items.push(createTask(text, { done: DONE_MARKS.has(match[1]!) }))
  }
  return items
}
