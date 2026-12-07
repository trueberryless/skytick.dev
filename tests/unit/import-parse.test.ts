import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseImport } from '~/utils/import/parse'
import type { ImportFile } from '~/utils/import/types'
import { createZip } from './zip'

const NOW = new Date('2026-12-07T12:00:00Z')

function fixture(name: string): ImportFile {
  return { name, data: new Uint8Array(readFileSync(`tests/fixtures/import/${name}`)) }
}

async function parse(...files: ImportFile[]) {
  return parseImport(files, NOW)
}

describe('parseImport', () => {
  it('reads a Todoist project with subtasks, links, priorities and repeating dates', async () => {
    const { lists } = await parse({ ...fixture('todoist.csv'), name: 'Groceries.csv' })
    expect(lists).toHaveLength(1)
    expect(lists[0]!.name).toBe('Groceries')
    expect(lists[0]!.source).toBe('todoist')
    expect(lists[0]!.tasks).toEqual([
      {
        children: [{ children: [], done: false, text: 'Get bread' }],
        done: false,
        dueOn: '2026-12-10',
        notes: 'Oat if they have it',
        starred: true,
        text: 'Buy milk',
      },
      { children: [], done: false, dueOn: '2027-01-03', link: 'https://example.com/post', text: 'Read the post' },
      { children: [], done: false, repeat: { freq: 'daily', interval: 3 }, text: 'Water the plants' },
      { children: [], done: false, text: 'Shopping ideas' },
    ])
  })

  it('reads a TickTick backup with checklists, subtasks and time zones', async () => {
    const { lists } = await parse(fixture('ticktick.csv'))
    expect(lists.map((l) => l.name)).toEqual(['Work', 'Home'])
    const [report, pack] = lists[0]!.tasks
    expect(report).toMatchObject({
      text: 'Send the report',
      dueOn: '2026-12-10',
      starred: true,
      notes: 'Numbers from Q4',
    })
    expect(report!.children).toMatchObject([{ text: 'Proofread', done: true, doneAt: '2026-12-02T10:00:00.000Z' }])
    expect(pack!.children).toMatchObject([
      { text: 'Laptop', done: false },
      { text: 'Charger', done: true },
    ])
    expect(pack!.notes).toBeUndefined()
    expect(lists[1]!.tasks[0]).toMatchObject({
      text: 'Stretch',
      dueOn: '2026-12-09',
      repeat: { freq: 'weekly', interval: 1, weekdays: [1, 3] },
    })
  })

  it('reads an OmniFocus export, nests actions and skips dropped ones', async () => {
    const { lists } = await parse(fixture('omnifocus.csv'))
    expect(lists.map((l) => l.name)).toEqual(['Garden', 'Inbox'])
    expect(lists[0]!.tasks).toMatchObject([
      {
        text: 'Plant tulips',
        dueOn: '2026-12-12',
        starred: true,
        notes: 'Before frost',
        children: [{ text: 'Buy bulbs', done: true }],
      },
    ])
    expect(lists[1]!.tasks).toMatchObject([{ text: 'Call mum', done: false }])
  })

  it('reads any CSV with a title column, such as an Outlook task export', async () => {
    const { lists } = await parse(fixture('outlook.csv'))
    expect(lists).toMatchObject([
      {
        name: 'Admin',
        source: 'csv',
        tasks: [
          { text: 'Renew passport', dueOn: '2027-01-15', notes: 'Bring photos', starred: true, done: false },
          { text: 'File taxes', done: true },
        ],
      },
    ])
  })

  it('reads semicolon CSVs with day-first dates and falls back to the file name', async () => {
    const { lists } = await parse({
      name: 'chores.csv',
      data: 'Task;Due;Done\n"Mop; the floor";03.04.2027;no\nDust;4/3/2027;yes',
    })
    expect(lists).toMatchObject([
      {
        name: 'chores',
        tasks: [
          { text: 'Mop; the floor', dueOn: '2027-04-03', done: false },
          { text: 'Dust', dueOn: '2027-04-03', done: true },
        ],
      },
    ])
  })

  it('reads iCalendar tasks with escapes, folding, parents and repeat rules', async () => {
    const { lists } = await parse(fixture('reminders.ics'))
    expect(lists).toHaveLength(1)
    expect(lists[0]!.name).toBe('Groceries')
    expect(lists[0]!.tasks).toEqual([
      {
        children: [{ children: [], done: true, doneAt: '2026-12-02T08:00:00.000Z', text: 'Pears' }],
        createdAt: '2026-12-01T10:00:00.000Z',
        done: false,
        dueOn: '2026-12-11',
        link: 'https://example.com/apples',
        notes: 'Green ones, please\nand crisp',
        starred: true,
        text: 'Apples',
      },
      {
        children: [],
        done: false,
        dueOn: '2026-12-10',
        repeat: { endOn: '2027-12-31', freq: 'weekly', interval: 1, weekdays: [4] },
        text: 'Take out the bins',
      },
      { children: [], done: false, text: 'A very long folded title' },
    ])
  })

  it('reads a Google Tasks Takeout file in position order', async () => {
    const { lists } = await parse(fixture('google-tasks.json'))
    expect(lists).toEqual([
      {
        name: 'My Tasks',
        rules: [],
        source: 'google-tasks',
        tasks: [
          {
            children: [{ children: [], done: true, doneAt: '2026-12-01T10:00:00.000Z', text: 'Child' }],
            done: false,
            dueOn: '2026-12-20',
            link: 'https://mail.google.com/x',
            notes: 'With notes',
            text: 'First',
          },
          { children: [], done: false, text: 'Second' },
        ],
      },
    ])
  })

  it('turns Google Keep checklists into lists and other notes into one list', async () => {
    const { lists } = await parse(
      fixture('keep-checklist.json'),
      fixture('keep-note.json'),
      fixture('keep-trashed.json'),
    )
    expect(lists.map((l) => l.name)).toEqual(['Google Keep', 'Baking'])
    expect(lists[0]!.tasks).toMatchObject([
      { text: 'Book the table', notes: 'For six people', starred: true, link: 'https://example.com/restaurant' },
    ])
    expect(lists[1]!.tasks.map((t) => [t.text, t.done])).toEqual([
      ['Eggs', false],
      ['Flour', true],
    ])
  })

  it('reads a Remember The Milk export with notes, subtasks and repeats', async () => {
    const { lists } = await parse(fixture('remember-the-milk.json'))
    expect(lists).toHaveLength(1)
    expect(lists[0]!.tasks).toMatchObject([
      {
        text: 'Pay rent',
        dueOn: '2026-01-01',
        link: 'https://bank.example',
        notes: 'Account\nAT12 3456',
        repeat: { freq: 'monthly', interval: 1, monthDay: 1 },
        starred: true,
        children: [{ text: 'Sign lease', done: true }],
      },
    ])
  })

  it('reads Markdown checklists, headings, labels and bullets', async () => {
    const { lists } = await parse(fixture('checklist.md'))
    const summary = lists.map((l) => [
      l.name,
      l.tasks.map((t) => [t.text, t.done, t.children.map((c) => [c.text, c.done])]),
    ])
    expect(summary).toEqual([
      [
        'Weekend',
        [
          [
            'Clean the bike',
            false,
            [
              ['Buy chain oil', true],
              ['Pump tyres', false],
            ],
          ],
          ['Laundry', true, []],
          ['Recipe', false, []],
        ],
      ],
      [
        'Packing',
        [
          ['Passport', false, []],
          ['Charger', true, []],
          ['Snacks', false, []],
        ],
      ],
    ])
    expect(lists[0]!.tasks[2]!.link).toBe('https://example.com/recipe')
  })

  it('reads pasted text with the given name, even when it starts with a bracket', async () => {
    const { lists } = await parse({ name: 'Imported', data: '[ ] One\n[x] Two\n\n  ' })
    expect(lists).toMatchObject([
      {
        name: 'Imported',
        tasks: [
          { text: 'One', done: false },
          { text: 'Two', done: true },
        ],
      },
    ])
  })

  it('reports files it cannot read', async () => {
    const result = await parse(
      { name: 'photo.png', data: new Uint8Array([1, 2, 3]) },
      { name: 'broken.json', data: '{ nope' },
      { name: 'other.json', data: '{"hello":1}' },
      { name: 'empty.txt', data: '   ' },
      { name: 'columns.csv', data: 'a,b\n1,2' },
    )
    expect(result).toEqual({
      lists: [],
      unreadable: ['photo.png', 'broken.json', 'other.json', 'empty.txt', 'columns.csv'],
    })
  })

  it('reads the files inside a ZIP and skips attachments', async () => {
    const zip = await createZip([
      ['Takeout/Tasks/Tasks.json', readFileSync('tests/fixtures/import/google-tasks.json', 'utf8'), true],
      ['Takeout/Keep/Baking.json', readFileSync('tests/fixtures/import/keep-checklist.json', 'utf8'), false],
      ['Takeout/Keep/Baking.html', '<html></html>', false],
      ['Takeout/', '', false],
    ])
    const { lists, unreadable } = await parse({ name: 'takeout.zip', data: zip })
    expect(lists.map((l) => [l.name, l.source])).toEqual([
      ['My Tasks', 'google-tasks'],
      ['Baking', 'google-keep'],
    ])
    expect(unreadable).toEqual([])
  })

  it('reports a damaged ZIP', async () => {
    const zip = await createZip([['a.txt', 'Task', false]])
    const { unreadable } = await parse({ name: 'bad.zip', data: zip.slice(0, zip.length - 22) })
    expect(unreadable).toEqual(['bad.zip'])
  })

  it('restores a Skytick export with subtasks, icons and repeating tasks and skips empty lists', async () => {
    const created = '2026-01-01T00:00:00.000Z'
    const data = JSON.stringify({
      app: 'skytick',
      version: 1,
      lists: [
        { rkey: 'l2', name: 'Second', order: 1, createdAt: created },
        { rkey: 'l1', name: 'Home', icon: 'home', order: 0, createdAt: created },
        { rkey: 'l3', name: 'Archived', archivedAt: created, createdAt: created },
      ],
      todos: [
        { rkey: 't2', list: 'l1', text: 'Child', parent: 't1', order: 0, done: true, createdAt: created },
        { rkey: 't1', list: 'l1', text: 'Parent', order: -1, done: false, starred: true, createdAt: created },
        {
          rkey: 't3',
          list: 'l1',
          text: 'Water',
          order: 2,
          done: false,
          recurrence: 'r1',
          occurrenceOn: '2026-12-07',
          dueOn: '2026-12-07',
          createdAt: created,
        },
        { rkey: 't4', list: 'l1', text: 'Gone', deletedAt: created, createdAt: created },
      ],
      recurrences: [
        {
          rkey: 'r1',
          list: 'l1',
          text: 'Water',
          freq: 'daily',
          interval: 1,
          startOn: '2026-01-01',
          lastGeneratedOn: '2026-12-07',
          createdAt: created,
        },
      ],
    })
    const { lists } = await parse({ name: 'skytick-2026-12-07.json', data })
    expect(lists.map((l) => l.name)).toEqual(['Home'])
    const [home] = lists
    expect(home!.icon).toBe('home')
    expect(home!.rules).toEqual([
      { text: 'Water', freq: 'daily', interval: 1, startOn: '2026-01-01', lastGeneratedOn: '2026-12-07' },
    ])
    expect(home!.tasks).toMatchObject([
      { text: 'Parent', starred: true, children: [{ text: 'Child', done: true }] },
      { text: 'Water', occurrence: { rule: 0, on: '2026-12-07' } },
    ])
  })

  it('finds the delimiter outside of quoted values', async () => {
    const { lists } = await parse({
      name: 'trip.csv',
      data: 'Title;Notes;"Tags, labels, extra, more"\nPack;Bag, shoes and hat;x',
    })
    expect(lists).toMatchObject([{ tasks: [{ text: 'Pack', notes: 'Bag, shoes and hat' }] }])
  })

  it('keeps commas in list names and splits only tag columns', async () => {
    const projects = await parse({ name: 'a.csv', data: 'Title,Project\nPaint,"House, garden"' })
    expect(projects.lists.map((l) => l.name)).toEqual(['House, garden'])
    const tags = await parse({ name: 'b.csv', data: 'Title,Tags\nPaint,"house;garden"' })
    expect(tags.lists.map((l) => l.name)).toEqual(['house'])
  })

  it('reads CSV headers in other languages', async () => {
    const { lists } = await parse({
      name: 'Liste.csv',
      data: 'Titel;Notizen;Fällig\nPflanzen gießen;Balkon;2027-01-02',
    })
    expect(lists).toMatchObject([{ tasks: [{ text: 'Pflanzen gießen', notes: 'Balkon', dueOn: '2027-01-02' }] }])
  })

  it('only treats a dash, star or plus followed by a space as a bullet', async () => {
    const { lists } = await parse({ name: 'Weather', data: '-5°C jacket\n+1 more chair\n- Scarf' })
    expect(lists[0]!.tasks.map((t) => t.text)).toEqual(['-5°C jacket', '+1 more chair', 'Scarf'])
  })

  it('ignores the properties of alarms inside a task', async () => {
    const data = [
      'BEGIN:VCALENDAR',
      'BEGIN:VTODO',
      'SUMMARY:Dentist',
      'BEGIN:VALARM',
      'DESCRIPTION:Reminder',
      'END:VALARM',
      'DESCRIPTION:Bring the card',
      'END:VTODO',
      'END:VCALENDAR',
    ].join('\r\n')
    const { lists } = await parse({ name: 'cal.ics', data })
    expect(lists[0]!.tasks).toMatchObject([{ text: 'Dentist', notes: 'Bring the card' }])
  })

  it('reads ZIP entries that start with ./', async () => {
    const zip = await createZip([
      ['./Tasks/Tasks.json', readFileSync('tests/fixtures/import/google-tasks.json', 'utf8'), false],
    ])
    const { lists } = await parse({ name: 'takeout.zip', data: zip })
    expect(lists.map((l) => l.name)).toEqual(['My Tasks'])
  })

  it('reports a ZIP with a damaged directory instead of importing part of it', async () => {
    const zip = await createZip([
      ['a.txt', 'One', false],
      ['b.txt', 'Two', false],
    ])
    const view = new DataView(zip.buffer)
    const end = zip.length - 22
    const second = view.getUint32(end + 16, true) + 46 + 'a.txt'.length
    view.setUint32(second, 0, true)
    const { lists, unreadable } = await parse({ name: 'half.zip', data: zip })
    expect(lists).toEqual([])
    expect(unreadable).toEqual(['half.zip'])
  })

  it('reports malformed files of a known format and keeps the others', async () => {
    const result = await parse(
      { name: 'broken.json', data: '{"app":"skytick","lists":{"oops":true}}' },
      { name: 'keep.json', data: '{"userEditedTimestampUsec":1,"textContent":"Hi","listContent":"nope"}' },
      { name: 'ok.txt', data: 'Fine' },
    )
    expect(result.lists.map((l) => l.name)).toEqual(['ok'])
    expect(result.unreadable).toEqual(['broken.json', 'Google Keep'])
  })

  it('keeps untitled checklists apart from the list of ordinary notes', async () => {
    const checklist = JSON.stringify({
      userEditedTimestampUsec: 1,
      title: '',
      listContent: [{ text: 'Socks', isChecked: false }],
    })
    const note = JSON.stringify({ userEditedTimestampUsec: 1, title: 'Call Sam', textContent: '' })
    const { lists } = await parse({ name: 'a.json', data: checklist }, { name: 'b.json', data: note })
    expect(lists.map((l) => [l.name, l.tasks.map((t) => t.text)])).toEqual([
      ['Google Keep', ['Call Sam']],
      ['Google Keep', ['Socks']],
    ])
  })
})
