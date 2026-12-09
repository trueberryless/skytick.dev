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
  const settled = new Set<string>()
  for (const node of nodes) {
    const path: string[] = []
    const onPath = new Set<string>()
    let current: string | null = node.rkey
    while (current && !settled.has(current) && !onPath.has(current)) {
      path.push(current)
      onPath.add(current)
      current = parents.get(current) ?? null
    }
    if (current && onPath.has(current)) {
      const root = path.slice(path.indexOf(current)).toSorted()[0]
      if (root) parents.set(root, null)
    }
    for (const key of path) settled.add(key)
  }
  return parents
}

export function ancestorsOf(parents: Map<string, string | null>, rkey: string): string[] {
  const chain: string[] = []
  const seen = new Set([rkey])
  let current = parents.get(rkey) ?? null
  while (current && !seen.has(current)) {
    chain.push(current)
    seen.add(current)
    current = parents.get(current) ?? null
  }
  return chain.toReversed()
}

export function depthOrder(parents: Map<string, string | null>, keys: string[]): { depth: number; rkey: string }[] {
  const children = new Map<string | null, string[]>()
  for (const rkey of keys) {
    const parent = parents.get(rkey) ?? null
    const bucket = children.get(parent)
    if (bucket) bucket.push(rkey)
    else children.set(parent, [rkey])
  }
  const ordered: { depth: number; rkey: string }[] = []
  const stack = (children.get(null) ?? []).toReversed().map((rkey) => ({ depth: 0, rkey }))
  while (stack.length) {
    const next = stack.pop()!
    ordered.push(next)
    for (const rkey of (children.get(next.rkey) ?? []).toReversed()) stack.push({ depth: next.depth + 1, rkey })
  }
  return ordered
}

export function parentChoices(
  parents: Map<string, string | null>,
  keys: string[],
  exclude: string,
): { path: (string | null)[]; rkey: string }[] {
  const choices: { path: (string | null)[]; rkey: string }[] = []
  const stack: string[] = []
  let skipBelow: number | null = null
  for (const { depth, rkey } of depthOrder(parents, keys)) {
    stack.length = depth
    stack.push(rkey)
    if (skipBelow !== null && depth > skipBelow) continue
    skipBelow = null
    if (rkey === exclude) {
      skipBelow = depth
      continue
    }
    choices.push({ path: [...foldTrail(stack, 2)], rkey })
  }
  return choices
}

export function foldTrail<T>(items: T[], keep = 2, lead = 1): (T | null)[] {
  if (items.length <= keep + lead) return items
  return [...items.slice(0, lead), null, ...items.slice(-keep)]
}
