import { describe, expect, it } from 'vitest'
import type { TodoValue } from '~/utils/records'
import { isNestedInStarred, starredRoots } from '~/utils/starred'

const row = (rkey: string, value: Partial<TodoValue> = {}) => ({
  rkey,
  value: { list: 'a', text: rkey, done: false, createdAt: '', ...value },
  synced: true,
})

describe('starredRoots', () => {
  it('nests only under starred tasks that are not subtasks themselves', () => {
    const todos = [
      row('p', { starred: true }),
      row('c', { starred: true, parent: 'p' }),
      row('g', { starred: true, parent: 'c' }),
      row('orphan', { starred: true, parent: 'gone' }),
      row('hidden', { starred: true, list: 'b' }),
      row('stray', { starred: true, list: 'b', parent: 'p' }),
    ]
    const roots = starredRoots(todos, (list) => list === 'a')
    expect([...roots.keys()]).toEqual(['p', 'orphan'])
    expect(todos.map((t) => isNestedInStarred(t.value, roots))).toEqual([false, true, false, false, false, false])
  })
})
