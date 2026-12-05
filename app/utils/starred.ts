import type { Row } from '~/utils/db'
import type { TodoValue } from '~/utils/records'

export function starredRoots(
  todos: Row<TodoValue>[],
  isShownList: (list: string) => boolean = () => true,
): Set<string> {
  const known = new Set(todos.map((x) => x.rkey))
  return new Set(
    todos
      .filter((x) => x.value.starred && isShownList(x.value.list) && (!x.value.parent || !known.has(x.value.parent)))
      .map((x) => x.rkey),
  )
}

export function isNestedInStarred(todo: TodoValue, roots: Set<string>): boolean {
  return Boolean(todo.parent && roots.has(todo.parent))
}
