import type { Row } from '~/utils/db'
import type { TodoValue } from '~/utils/records'

export function starredRoots(
  todos: Row<TodoValue>[],
  isShownList: (list: string) => boolean = () => true,
): Map<string, string> {
  const known = new Set(todos.map((x) => x.rkey))
  return new Map(
    todos
      .filter((x) => x.value.starred && isShownList(x.value.list) && (!x.value.parent || !known.has(x.value.parent)))
      .map((x) => [x.rkey, x.value.list]),
  )
}

export function isNestedInStarred(todo: TodoValue, roots: Map<string, string>): boolean {
  return Boolean(todo.parent && roots.get(todo.parent) === todo.list)
}
