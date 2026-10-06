import { describe, expect, it } from 'vitest'
import type { Row } from '~/utils/db'
import { normalizeName, planMerge } from '~/utils/merge'
import type { ListValue, RecurrenceValue, TodoValue } from '~/utils/records'

const at = (n: number) => `2026-01-0${n}T00:00:00.000Z`

function list(rkey: string, name: string, synced: boolean, day = 1): Row<ListValue> {
  return { rkey, synced, value: { name, createdAt: at(day) } }
}

function todo(
  rkey: string,
  listRkey: string,
  text: string,
  synced: boolean,
  extra: Partial<TodoValue> = {},
): Row<TodoValue> {
  return { rkey, synced, value: { list: listRkey, text, done: false, createdAt: at(1), ...extra } }
}

function rule(
  rkey: string,
  listRkey: string,
  text: string,
  synced: boolean,
  extra: Partial<RecurrenceValue> = {},
): Row<RecurrenceValue> {
  return {
    rkey,
    synced,
    value: { list: listRkey, text, freq: 'daily', interval: 1, startOn: '2026-01-01', createdAt: at(1), ...extra },
  }
}

const empty = { todos: [], rules: [] }

describe('normalizeName', () => {
  it('ignores case and whitespace', () => {
    expect(normalizeName('  My   List ')).toBe('my list')
  })
})

describe('planMerge lists', () => {
  it('drops the untouched default list when the account already has lists', () => {
    const plan = planMerge({
      lists: [list('local', 'Aufgaben', false, 2), list('remote', 'Tasks', true)],
      ...empty,
      defaultListRkey: 'local',
    })
    expect(plan.removedLists).toEqual([{ rkey: 'local', synced: false }])
  })

  it('keeps a default list that already has tasks and merges it by name instead', () => {
    const plan = planMerge({
      lists: [list('local', 'Tasks', false, 2), list('remote', 'Tasks', true)],
      todos: [todo('t', 'local', 'Buy milk', false)],
      rules: [],
      defaultListRkey: 'local',
    })
    expect(plan.removedLists).toEqual([{ rkey: 'local', synced: false }])
    expect(plan.movedTodos).toEqual([{ rkey: 't', patch: { list: 'remote' } }])
  })

  it('keeps the default list when nothing else exists', () => {
    const plan = planMerge({ lists: [list('local', 'Tasks', false)], ...empty, defaultListRkey: 'local' })
    expect(plan.removedLists).toEqual([])
  })

  it('merges lists with the same name, keeping the synced then the oldest one', () => {
    const plan = planMerge({
      lists: [list('b', 'work', true, 3), list('a', ' Work ', true, 2), list('c', 'Home', true)],
      todos: [todo('t', 'b', 'x', true)],
      rules: [rule('r', 'b', 'y', true)],
    })
    expect(plan.removedLists).toEqual([{ rkey: 'b', synced: true }])
    expect(plan.movedTodos).toEqual([{ rkey: 't', patch: { list: 'a' } }])
    expect(plan.movedRules).toEqual([{ rkey: 'r', list: 'a' }])
  })

  it('does nothing for distinct lists', () => {
    const plan = planMerge({ lists: [list('a', 'A', true), list('b', 'B', false)], ...empty })
    expect(plan).toEqual({ removedLists: [], removedTodos: [], removedRules: [], movedTodos: [], movedRules: [] })
  })
})

describe('planMerge tasks', () => {
  const lists = [list('l', 'Tasks', true)]

  it('drops local tasks the account already has', () => {
    const plan = planMerge({
      lists,
      todos: [
        todo('remote', 'l', 'Buy milk', true),
        todo('local', 'l', ' buy  MILK', false),
        todo('other', 'l', 'Eggs', false),
      ],
      rules: [],
    })
    expect(plan.removedTodos).toEqual([{ rkey: 'local', synced: false }])
  })

  it('keeps tasks that differ in state, deadline or list', () => {
    const plan = planMerge({
      lists,
      todos: [
        todo('remote', 'l', 'Pay', true),
        todo('done', 'l', 'Pay', false, { done: true }),
        todo('due', 'l', 'Pay', false, { dueOn: '2026-02-01' }),
      ],
      rules: [],
    })
    expect(plan.removedTodos).toEqual([])
  })

  it('never removes tasks that are already synced', () => {
    const plan = planMerge({ lists, todos: [todo('a', 'l', 'Same', true), todo('b', 'l', 'Same', true)], rules: [] })
    expect(plan.removedTodos).toEqual([])
  })
})

describe('planMerge recurring tasks', () => {
  const lists = [list('l', 'Tasks', true)]

  it('drops a local rule the account already has and re-links or drops its tasks', () => {
    const plan = planMerge({
      lists,
      rules: [rule('remote', 'l', 'Water plants', true), rule('local', 'l', 'water plants', false)],
      todos: [
        todo('remoteDay', 'l', 'Water plants', true, { recurrence: 'remote', occurrenceOn: '2026-01-02' }),
        todo('localSameDay', 'l', 'Water plants', false, { recurrence: 'local', occurrenceOn: '2026-01-02' }),
        todo('localOtherDay', 'l', 'Water plants', false, { recurrence: 'local', occurrenceOn: '2026-01-03' }),
      ],
    })
    expect(plan.removedRules).toEqual([{ rkey: 'local', synced: false }])
    expect(plan.removedTodos).toEqual([{ rkey: 'localSameDay', synced: false }])
    expect(plan.movedTodos).toEqual([{ rkey: 'localOtherDay', patch: { recurrence: 'remote' } }])
  })

  it('keeps rules that differ in schedule', () => {
    const plan = planMerge({
      lists,
      rules: [rule('remote', 'l', 'Run', true), rule('local', 'l', 'Run', false, { freq: 'weekly', weekdays: [1] })],
      todos: [],
    })
    expect(plan.removedRules).toEqual([])
  })
})
