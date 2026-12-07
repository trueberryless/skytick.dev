import type { ImportedList, ImportedTask } from './types'

export function countTasks(list: ImportedList, onlyDone = false): number {
  return countIn(list.tasks, onlyDone)
}

export function includesDoneByDefault(lists: ImportedList[]): boolean {
  return lists.every((list) => list.source === 'skytick' || countTasks(list) === countTasks(list, true))
}

function countIn(tasks: ImportedTask[], onlyDone: boolean): number {
  return tasks.reduce((sum, task) => sum + (!onlyDone || task.done ? 1 : 0) + countIn(task.children, onlyDone), 0)
}
