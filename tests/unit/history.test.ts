import { describe, expect, it } from 'vitest'
import {
  canStep,
  COALESCE_MS,
  describeChanges,
  diffSnapshots,
  HISTORY_LIMIT,
  isHistoryState,
  recordEntry,
  scopeForPath,
  snapshotKey,
  stepHistory,
  type HistoryEntry,
  type HistoryState,
} from '~/utils/history'

const data = (summary: string, at = 0): HistoryEntry => ({ kind: 'data', at, summary, changes: [] })
const pref = (before: unknown, after: unknown, at = 0): HistoryEntry => ({
  kind: 'pref',
  at,
  key: 'theme',
  before,
  after,
})

describe('scopeForPath', () => {
  it('maps routes to a scope', () => {
    expect(scopeForPath('/')).toBe('home')
    expect(scopeForPath('/settings')).toBe('settings')
    expect(scopeForPath('/settings/')).toBe('settings')
    expect(scopeForPath('/login')).toBeNull()
    expect(scopeForPath('/translations/review')).toBeNull()
  })
})

describe('diffSnapshots', () => {
  it('reports added, changed and removed records and ignores equal ones', () => {
    const before = new Map<string, unknown>([
      [snapshotKey('todo', 'a'), { text: 'a', done: false }],
      [snapshotKey('todo', 'b'), { text: 'b' }],
      [snapshotKey('list', 'l'), { name: 'Tasks' }],
    ])
    const after = new Map<string, unknown>([
      [snapshotKey('todo', 'a'), { text: 'a', done: true }],
      [snapshotKey('todo', 'c'), { text: 'c' }],
      [snapshotKey('list', 'l'), { name: 'Tasks' }],
    ])
    expect(diffSnapshots(before, after)).toEqual([
      { collection: 'todo', rkey: 'a', before: { text: 'a', done: false }, after: { text: 'a', done: true } },
      { collection: 'todo', rkey: 'b', before: { text: 'b' }, after: null },
      { collection: 'todo', rkey: 'c', before: null, after: { text: 'c' } },
    ])
  })

  it('keeps colons inside record keys', () => {
    const after = new Map<string, unknown>([[snapshotKey('todo', 'a:b'), { text: 'x' }]])
    expect(diffSnapshots(new Map(), after)[0]).toMatchObject({ collection: 'todo', rkey: 'a:b' })
  })
})

describe('describeChanges', () => {
  it('names the first record by its text or name', () => {
    expect(describeChanges([{ collection: 'todo', rkey: 'a', before: { text: 'Milk' }, after: null }])).toBe('Milk')
    expect(describeChanges([{ collection: 'list', rkey: 'l', before: null, after: { name: 'Work' } }])).toBe('Work')
    expect(describeChanges([])).toBe('')
  })
})

describe('recordEntry', () => {
  it('appends to the scope and clears its redo stack', () => {
    let state: HistoryState = { home: { undo: [data('a')], redo: [data('r')] }, settings: { undo: [], redo: [] } }
    state = recordEntry(state, 'home', data('b'))
    expect(state.home!.undo.map((e) => e.kind === 'data' && e.summary)).toEqual(['a', 'b'])
    expect(state.home!.redo).toEqual([])
    expect(state.settings).toEqual({ undo: [], redo: [] })
  })

  it('merges quick changes of the same preference into one step', () => {
    let state = recordEntry({}, 'settings', pref('light', 'dark', 1000))
    state = recordEntry(state, 'settings', pref('dark', 'system', 1000 + COALESCE_MS - 1))
    expect(state.settings!.undo).toEqual([pref('light', 'system', 1000 + COALESCE_MS - 1)])
    state = recordEntry(state, 'settings', pref('system', 'light', 1000 + COALESCE_MS * 3))
    expect(state.settings!.undo).toHaveLength(2)
  })

  it('drops a merged step that ends where it started', () => {
    let state = recordEntry({}, 'settings', pref('light', 'dark', 0))
    state = recordEntry(state, 'settings', pref('dark', 'light', 10))
    expect(state.settings!.undo).toEqual([])
  })

  it('keeps at most the history limit', () => {
    let state: HistoryState = {}
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) state = recordEntry(state, 'home', data(String(i)))
    expect(state.home!.undo).toHaveLength(HISTORY_LIMIT)
    expect(state.home!.undo[0]).toMatchObject({ summary: '5' })
  })
})

describe('stepHistory', () => {
  it('moves entries between the undo and redo stacks of one scope', () => {
    const start: HistoryState = {
      home: { undo: [data('a'), data('b')], redo: [] },
      settings: { undo: [data('s')], redo: [] },
    }
    const undone = stepHistory(start, 'home', 'undo')!
    expect(undone.entry).toMatchObject({ summary: 'b' })
    expect(undone.state.home).toEqual({ undo: [data('a')], redo: [data('b')] })
    expect(undone.state.settings).toBe(start.settings)

    const redone = stepHistory(undone.state, 'home', 'redo')!
    expect(redone.state.home).toEqual({ undo: [data('a'), data('b')], redo: [] })
  })

  it('returns null when there is nothing to step', () => {
    expect(stepHistory({}, 'home', 'undo')).toBeNull()
    expect(stepHistory({ home: { undo: [], redo: [] } }, 'home', 'redo')).toBeNull()
  })
})

describe('canStep', () => {
  it('only looks at the given scope', () => {
    const state: HistoryState = { home: { undo: [data('a')], redo: [] }, settings: { undo: [], redo: [data('r')] } }
    expect(canStep(state, 'home', 'undo')).toBe(true)
    expect(canStep(state, 'home', 'redo')).toBe(false)
    expect(canStep(state, 'settings', 'undo')).toBe(false)
    expect(canStep(state, 'settings', 'redo')).toBe(true)
    expect(canStep(state, null, 'undo')).toBe(false)
  })
})

describe('isHistoryState', () => {
  it('accepts well formed state and rejects anything else', () => {
    expect(isHistoryState({})).toBe(true)
    expect(isHistoryState({ home: { undo: [], redo: [] } })).toBe(true)
    expect(isHistoryState(null)).toBe(false)
    expect(isHistoryState([])).toBe(false)
    expect(isHistoryState({ home: { undo: 1 } })).toBe(false)
    expect(isHistoryState({ home: null })).toBe(false)
    expect(isHistoryState({ settings: { undo: [pref('light', 'dark'), data('Milk')], redo: [] } })).toBe(true)
    expect(isHistoryState({ settings: { undo: [{ kind: 'pref', key: 'views' }], redo: [] } })).toBe(false)
    expect(isHistoryState({ settings: { undo: [], redo: [null] } })).toBe(false)
  })
})
