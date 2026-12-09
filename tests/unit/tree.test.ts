import { describe, expect, it } from 'vitest'
import { ancestorsOf, depthOrder, foldTrail, parentChoices, resolveParents } from '~/utils/tree'

const node = (rkey: string, parent?: string, list = 'inbox') => ({ list, parent, rkey })

describe('resolveParents', () => {
  it('keeps parents in the same list', () => {
    const parents = resolveParents([node('trip'), node('packing', 'trip'), node('socks', 'packing')])
    expect([...parents]).toEqual([
      ['trip', null],
      ['packing', 'trip'],
      ['socks', 'packing'],
    ])
  })

  it('treats missing parents, parents in other lists and self parents as top level', () => {
    const parents = resolveParents([node('a', 'gone'), node('b', 'c'), node('c', undefined, 'other'), node('d', 'd')])
    expect([parents.get('a'), parents.get('b'), parents.get('d')]).toEqual([null, null, null])
  })

  it('breaks a loop at its smallest key so every task stays reachable', () => {
    const parents = resolveParents([node('c', 'a'), node('a', 'b'), node('b', 'c'), node('d', 'b')])
    expect(parents.get('a')).toBeNull()
    expect([parents.get('b'), parents.get('c'), parents.get('d')]).toEqual(['c', 'a', 'b'])
  })
})

describe('ancestorsOf', () => {
  it('lists the ancestors from the top down', () => {
    const parents = resolveParents([node('trip'), node('packing', 'trip'), node('socks', 'packing')])
    expect(ancestorsOf(parents, 'socks')).toEqual(['trip', 'packing'])
    expect(ancestorsOf(parents, 'trip')).toEqual([])
  })
})

describe('parentChoices', () => {
  it('lists every task except the given one and its subtasks, with a folded path', () => {
    const rows = [
      node('home'),
      node('garden', 'home'),
      node('shed', 'garden'),
      node('tools', 'shed'),
      node('trip'),
      node('packing', 'trip'),
      node('socks', 'packing'),
    ]
    const choices = parentChoices(
      resolveParents(rows),
      rows.map((row) => row.rkey),
      'packing',
    )
    expect(choices).toEqual([
      { path: ['home'], rkey: 'home' },
      { path: ['home', 'garden'], rkey: 'garden' },
      { path: ['home', 'garden', 'shed'], rkey: 'shed' },
      { path: ['home', null, 'shed', 'tools'], rkey: 'tools' },
      { path: ['trip'], rkey: 'trip' },
    ])
  })

  it('offers the parents of the last task of a very deep chain in linear time', () => {
    const chain = Array.from({ length: 20_000 }, (_, index) => node(`t${index}`, index ? `t${index - 1}` : undefined))
    const parents = resolveParents(chain)
    const started = performance.now()
    const choices = parentChoices(
      parents,
      chain.map((row) => row.rkey),
      't19999',
    )
    expect(ancestorsOf(parents, 't19999')).toHaveLength(19_999)
    expect(performance.now() - started).toBeLessThan(2000)
    expect(choices).toHaveLength(19_999)
    expect(choices.at(-1)).toEqual({ path: ['t0', null, 't19997', 't19998'], rkey: 't19998' })
  })
})

describe('depthOrder', () => {
  it('walks the tree depth first in the given order', () => {
    const parents = resolveParents([node('trip'), node('milk'), node('packing', 'trip'), node('socks', 'packing')])
    expect(depthOrder(parents, ['trip', 'milk', 'packing', 'socks'])).toEqual([
      { depth: 0, rkey: 'trip' },
      { depth: 1, rkey: 'packing' },
      { depth: 2, rkey: 'socks' },
      { depth: 0, rkey: 'milk' },
    ])
  })
})

describe('depthOrder with a very deep chain', () => {
  it('walks a chain deeper than the call stack allows', () => {
    const chain = Array.from({ length: 50_000 }, (_, index) => node(`t${index}`, index ? `t${index - 1}` : undefined))
    const ordered = depthOrder(
      resolveParents(chain),
      chain.map((row) => row.rkey),
    )
    expect(ordered).toHaveLength(50_000)
    expect(ordered.at(-1)).toEqual({ depth: 49_999, rkey: 't49999' })
  })
})

describe('depthOrder with a very wide list', () => {
  it('orders many main tasks in linear time', () => {
    const roots = Array.from({ length: 200_000 }, (_, index) => node(`t${index}`))
    const started = performance.now()
    const ordered = depthOrder(
      resolveParents(roots),
      roots.map((row) => row.rkey),
    )
    expect(performance.now() - started).toBeLessThan(2000)
    expect(ordered.map((row) => row.rkey).slice(0, 3)).toEqual(['t0', 't1', 't2'])
    expect(ordered.at(-1)).toEqual({ depth: 0, rkey: 't199999' })
  })
})

describe('foldTrail', () => {
  it('keeps short trails whole', () => {
    expect(foldTrail(['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
  })

  it('folds the middle of a long trail into one gap', () => {
    expect(foldTrail(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', null, 'd', 'e'])
  })

  it('can fold everything before the last items', () => {
    expect(foldTrail(['a', 'b', 'c'], 1, 0)).toEqual([null, 'c'])
    expect(foldTrail(['a'], 1, 0)).toEqual(['a'])
  })
})
