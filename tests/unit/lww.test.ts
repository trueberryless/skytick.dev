import { describe, expect, it } from 'vitest'
import { mergeSharedRecords } from '~/utils/lww'

const todo = (text: string, updatedAt?: string, extra: object = {}) => ({
  list: 'l',
  text,
  done: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...(updatedAt ? { updatedAt } : {}),
  ...extra,
})

describe('mergeSharedRecords', () => {
  it('keeps the newest copy of each record across members', () => {
    const merged = mergeSharedRecords([
      { collection: 'todo', repo: 'did:a', rkey: 't1', value: todo('old', '2026-01-02T00:00:00.000Z') },
      { collection: 'todo', repo: 'did:b', rkey: 't1', value: todo('new', '2026-01-03T00:00:00.000Z') },
      { collection: 'todo', repo: 'did:a', rkey: 't2', value: todo('only') },
    ])
    expect(merged.map((r) => [r.rkey, (r.value as unknown as { text: string }).text, r.author])).toEqual([
      ['t1', 'new', 'did:b'],
      ['t2', 'only', 'did:a'],
    ])
  })

  it('drops records whose newest copy is a deletion', () => {
    const merged = mergeSharedRecords([
      { collection: 'todo', repo: 'did:a', rkey: 't1', value: todo('x', '2026-01-02T00:00:00.000Z') },
      {
        collection: 'todo',
        repo: 'did:b',
        rkey: 't1',
        value: todo('x', '2026-01-04T00:00:00.000Z', { deletedAt: '2026-01-04T00:00:00.000Z' }),
      },
    ])
    expect(merged).toEqual([])
  })

  it('breaks ties in favour of deletions, then by author', () => {
    const at = '2026-01-02T00:00:00.000Z'
    expect(
      mergeSharedRecords([
        { collection: 'todo', repo: 'did:z', rkey: 't', value: todo('x', at, { deletedAt: at }) },
        { collection: 'todo', repo: 'did:a', rkey: 't', value: todo('x', at) },
      ]),
    ).toEqual([])
    const [winner] = mergeSharedRecords([
      { collection: 'todo', repo: 'did:a', rkey: 't', value: todo('a', at) },
      { collection: 'todo', repo: 'did:b', rkey: 't', value: todo('b', at) },
    ])
    expect(winner!.author).toBe('did:b')
  })
})
