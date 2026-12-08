export interface TreeNode {
  list: string
  parent: string | null | undefined
  rkey: string
}

export function resolveParents(nodes: TreeNode[]): Map<string, string | null> {
  const byKey = new Map(nodes.map((node) => [node.rkey, node]))
  const parents = new Map<string, string | null>()
  for (const node of nodes) {
    const main = node.parent ? byKey.get(node.parent) : undefined
    parents.set(node.rkey, main && main.list === node.list && main.rkey !== node.rkey ? main.rkey : null)
  }
  for (const node of nodes) {
    const path: string[] = []
    const onPath = new Set<string>()
    let current: string | null = node.rkey
    while (current && !onPath.has(current)) {
      path.push(current)
      onPath.add(current)
      current = parents.get(current) ?? null
    }
    if (!current) continue
    const loop = path.slice(path.indexOf(current))
    const root = loop.toSorted()[0]
    if (root) parents.set(root, null)
  }
  return parents
}

export function ancestorsOf(parents: Map<string, string | null>, rkey: string): string[] {
  const chain: string[] = []
  const seen = new Set([rkey])
  let current = parents.get(rkey) ?? null
  while (current && !seen.has(current)) {
    chain.unshift(current)
    seen.add(current)
    current = parents.get(current) ?? null
  }
  return chain
}

export function isWithin(parents: Map<string, string | null>, rkey: string, ancestor: string): boolean {
  return rkey === ancestor || ancestorsOf(parents, rkey).includes(ancestor)
}

export function depthOrder(parents: Map<string, string | null>, keys: string[]): { depth: number; rkey: string }[] {
  const children = new Map<string | null, string[]>()
  for (const rkey of keys) {
    const parent = parents.get(rkey) ?? null
    children.set(parent, [...(children.get(parent) ?? []), rkey])
  }
  const ordered: { depth: number; rkey: string }[] = []
  const visit = (parent: string | null, depth: number) => {
    for (const rkey of children.get(parent) ?? []) {
      ordered.push({ depth, rkey })
      visit(rkey, depth + 1)
    }
  }
  visit(null, 0)
  return ordered
}

export function foldTrail<T>(items: T[], keep = 2, lead = 1): (T | null)[] {
  if (items.length <= keep + lead) return items
  return [...items.slice(0, lead), null, ...items.slice(-keep)]
}
