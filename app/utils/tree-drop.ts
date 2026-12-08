export interface TreeRow {
  parent: string | null
  rkey: string
}

export interface TreeDrop {
  index: number
  parent: string | null
}

export function resolveTreeDrop(rows: TreeRow[], from: number, to: number, outdent: boolean): TreeDrop {
  const rest = rows.filter((_, index) => index !== from)
  const above = rest[to - 1]
  const below = rest[to]
  const parent = below?.parent ? below.parent : !above || outdent ? null : (above.parent ?? above.rkey)
  const index = rest.slice(0, to).filter((row) => row.parent === parent).length

  return { index, parent }
}
