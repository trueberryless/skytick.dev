import { describe, expect, it } from 'vitest'
import type { ImportContext } from '~/utils/import/plan'
import { planImport } from '~/utils/import/plan'
import type { ImportedList } from '~/utils/import/types'
import { createList, createTask } from '~/utils/import/values'
import { occurrenceRkey } from '~/utils/recurrence'

const NOW = '2026-12-07T12:00:00.000Z'

function context(overrides: Partial<ImportContext> = {}): ImportContext {
  let n = 0
  return {
    lists: [],
    newRkey: () => `k${++n}`,
    now: NOW,
    rules: [],
    today: '2026-12-07',
    todos: [],
    ...overrides,
  }
}

function list(name: string, tasks = [createTask('One')]): ImportedList {
  return createList(name, 'text', tasks)
}

describe('planImport', () => {
  it('creates a list per imported list after the existing ones', () => {
    const plan = planImport(
      [list('Work'), list('Home')],
      { includeDone: true, merge: false },
      context({
        lists: [{ rkey: 'a', value: { name: 'Work', order: 4, createdAt: NOW } }],
      }),
    )
    expect(plan.lists).toEqual([
      { rkey: 'k1', value: { name: 'Work', order: 5, createdAt: NOW } },
      { rkey: 'k3', value: { name: 'Home', order: 6, createdAt: NOW } },
    ])
    expect(plan.todos.map((t) => [t.value.list, t.value.text, t.value.order])).toEqual([
      ['k1', 'One', -1],
      ['k3', 'One', -1],
    ])
  })

  it('keeps task fields, orders subtasks and drops invalid values', () => {
    const task = createTask('  Parent   task ', {
      children: [createTask('A'), createTask('B', { done: true, doneAt: 'nonsense' })],
      createdAt: '2026-01-01T00:00:00Z',
      dueOn: '2026-12-24',
      link: 'javascript:alert(1)',
      notes: `  ${'n'.repeat(2100)}  `,
      remindAt: '2026-12-24T09:00:00Z',
      starred: true,
    })
    const plan = planImport([list('x'.repeat(120), [task])], { includeDone: true, merge: false }, context())
    expect(plan.lists[0]!.value.name).toHaveLength(100)
    const [parent, a, b] = plan.todos
    expect(parent!.value).toEqual({
      list: 'k1',
      text: 'Parent task',
      done: false,
      order: -1,
      createdAt: '2026-01-01T00:00:00.000Z',
      starred: true,
      dueOn: '2026-12-24',
      notes: 'n'.repeat(2000),
      remindAt: '2026-12-24T09:00:00.000Z',
    })
    expect(a!.value).toMatchObject({ text: 'A', parent: parent!.rkey, order: 0 })
    expect(b!.value).toMatchObject({ text: 'B', parent: parent!.rkey, order: 1, done: true, doneAt: NOW })
  })

  it('leaves out completed tasks unless asked and keeps their open subtasks', () => {
    const done = createTask('Done', {
      done: true,
      children: [createTask('Still open'), createTask('Closed', { done: true })],
    })
    const open = createTask('Open', { children: [createTask('Closed child', { done: true })] })
    const plan = planImport([list('L', [done, open])], { includeDone: false, merge: false }, context())
    expect(plan.todos.map((t) => [t.value.text, t.value.parent ?? null])).toEqual([
      ['Still open', null],
      ['Open', null],
    ])
  })

  it('adds to lists with the same name and skips tasks that are already there', () => {
    const plan = planImport(
      [
        list('groceries ', [createTask('Milk'), createTask('Bread')]),
        list('Groceries', [createTask('bread'), createTask('Eggs')]),
      ],
      { includeDone: true, merge: true },
      context({
        lists: [{ rkey: 'g', value: { name: 'Groceries', createdAt: NOW } }],
        todos: [{ value: { list: 'g', text: 'milk', done: true, order: -3, createdAt: NOW } }],
      }),
    )
    expect(plan.lists).toEqual([])
    expect(plan.skipped).toBe(2)
    expect(plan.todos.map((t) => [t.value.list, t.value.text, t.value.order])).toEqual([
      ['g', 'Bread', -4],
      ['g', 'Eggs', -5],
    ])
  })

  it('merges imported lists with each other when they share a name', () => {
    const plan = planImport([list('A'), list('a', [createTask('Two')])], { includeDone: true, merge: true }, context())
    expect(plan.lists).toHaveLength(1)
    expect(plan.todos.map((t) => [t.value.list, t.value.text])).toEqual([
      ['k1', 'One'],
      ['k1', 'Two'],
    ])
  })

  it('turns repeating tasks into a repeating rule with the current task as its occurrence', () => {
    const tasks = [
      createTask('Bins', {
        dueOn: '2026-12-10',
        repeat: { freq: 'weekly', interval: 1, weekdays: [4], endOn: '2027-12-31' },
      }),
      createTask('Water', { repeat: { freq: 'monthly', interval: 2, monthDay: 15 } }),
      createTask('Old', { done: true, repeat: { freq: 'daily', interval: 1 } }),
    ]
    const plan = planImport([list('L', tasks)], { includeDone: true, merge: false }, context())
    expect(plan.rules).toEqual([
      {
        rkey: 'k2',
        value: {
          list: 'k1',
          text: 'Bins',
          freq: 'weekly',
          interval: 1,
          weekdays: [4],
          endOn: '2027-12-31',
          startOn: '2026-12-10',
          lastGeneratedOn: '2026-12-10',
          createdAt: NOW,
        },
      },
      {
        rkey: 'k3',
        value: {
          list: 'k1',
          text: 'Water',
          freq: 'monthly',
          interval: 2,
          monthDay: 15,
          startOn: '2026-12-07',
          lastGeneratedOn: '2026-12-07',
          createdAt: NOW,
        },
      },
    ])
    expect(plan.todos[0]).toMatchObject({
      rkey: occurrenceRkey('k2', '2026-12-10'),
      value: { recurrence: 'k2', occurrenceOn: '2026-12-10', dueOn: '2026-12-10' },
    })
    expect(plan.todos[1]).toMatchObject({
      rkey: occurrenceRkey('k3', '2026-12-07'),
      value: { recurrence: 'k3', occurrenceOn: '2026-12-07', dueOn: '2026-12-07' },
    })
    expect(plan.todos[2]!.value.recurrence).toBeUndefined()
  })

  it('restores rules and their occurrences and skips rules that already exist', () => {
    const imported = createList('Home', 'skytick', [
      createTask('Water', { occurrence: { rule: 0, on: '2026-12-07' } }),
      createTask('Feed', { occurrence: { rule: 1, on: '2026-12-07' } }),
      createTask('Bad', { occurrence: { rule: 2, on: 'soon' } }),
    ])
    imported.icon = 'home'
    imported.rules = [
      {
        text: 'Water',
        freq: 'daily',
        interval: 1,
        startOn: '2026-01-01',
        remindHour: 8,
        paused: true,
        lastGeneratedOn: '2026-12-07',
      },
      { text: 'Feed', freq: 'daily', interval: 1, startOn: '2026-01-01' },
      { text: 'Bad', freq: 'daily', interval: 1, startOn: 'never' },
    ]
    const fresh = planImport([imported], { includeDone: true, merge: false }, context())
    expect(fresh.lists[0]!.value.icon).toBe('home')
    expect(fresh.rules.map((r) => r.value)).toEqual([
      {
        list: 'k1',
        text: 'Water',
        freq: 'daily',
        interval: 1,
        startOn: '2026-01-01',
        remindHour: 8,
        paused: true,
        lastGeneratedOn: '2026-12-07',
        createdAt: NOW,
      },
      { list: 'k1', text: 'Feed', freq: 'daily', interval: 1, startOn: '2026-01-01', createdAt: NOW },
    ])
    expect(fresh.todos.map((t) => [t.rkey, t.value.recurrence ?? null])).toEqual([
      [occurrenceRkey('k2', '2026-12-07'), 'k2'],
      [occurrenceRkey('k3', '2026-12-07'), 'k3'],
      ['k4', null],
    ])

    const merged = planImport(
      [imported],
      { includeDone: true, merge: true },
      context({
        lists: [{ rkey: 'h', value: { name: 'Home', createdAt: NOW } }],
        rules: [
          { value: { list: 'h', text: 'water', freq: 'daily', interval: 1, startOn: '2026-01-01', createdAt: NOW } },
        ],
      }),
    )
    expect(merged.rules.map((r) => r.value.text)).toEqual(['Feed'])
    expect(merged.skipped).toBe(1)
    expect(merged.todos[0]!.value.recurrence).toBeUndefined()
  })

  it('ignores unknown icons and tasks without text', () => {
    const imported = createList('', 'text', [createTask('   ')])
    imported.icon = 'rocket-ship'
    const plan = planImport([imported], { includeDone: true, merge: false }, context())
    expect(plan.lists).toEqual([{ rkey: 'k1', value: { name: 'Skytick', order: 0, createdAt: NOW } }])
    expect(plan.todos).toEqual([])
    expect(plan.skipped).toBe(0)
  })
})
