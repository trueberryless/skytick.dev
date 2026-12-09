import { describe, expect, it } from 'vitest'
import type { TreeRow } from '~/utils/tree-drop'
import { resolveTreeDrop } from '~/utils/tree-drop'

const rows: TreeRow[] = [
  { parent: null, rkey: 'trip' },
  { parent: 'trip', rkey: 'passport' },
  { parent: 'trip', rkey: 'tickets' },
  { parent: 'trip', rkey: 'socks' },
  { parent: null, rkey: 'milk' },
  { parent: null, rkey: 'bills' },
]

describe('resolveTreeDrop', () => {
  it('keeps a subtask where it is when it does not move', () => {
    expect(resolveTreeDrop(rows, 2, 2, false)).toEqual({ index: 1, parent: 'trip' })
  })

  it('reorders a subtask among its siblings', () => {
    expect(resolveTreeDrop(rows, 3, 1, false)).toEqual({ index: 0, parent: 'trip' })
    expect(resolveTreeDrop(rows, 1, 3, false)).toEqual({ index: 2, parent: 'trip' })
  })

  it('stays a subtask between siblings even when pulled out', () => {
    expect(resolveTreeDrop(rows, 3, 2, true)).toEqual({ index: 1, parent: 'trip' })
  })

  it('makes the last subtask a main task right after its group when pulled out', () => {
    expect(resolveTreeDrop(rows, 3, 3, true)).toEqual({ index: 1, parent: null })
  })

  it('moves a subtask under a main task without subtasks', () => {
    expect(resolveTreeDrop(rows, 1, 4, false)).toEqual({ index: 0, parent: 'milk' })
  })

  it('makes a subtask a main task between main tasks when pulled out', () => {
    expect(resolveTreeDrop(rows, 1, 4, true)).toEqual({ index: 2, parent: null })
  })

  it('makes a subtask the first main task above everything', () => {
    expect(resolveTreeDrop(rows, 2, 0, false)).toEqual({ index: 0, parent: null })
  })
})
