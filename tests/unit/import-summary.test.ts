import { describe, expect, it } from 'vitest'
import { countTasks, includesDoneByDefault } from '~/utils/import/summary'
import { createList, createTask } from '~/utils/import/values'

describe('countTasks', () => {
  it('counts subtasks at every depth', () => {
    const list = createList('L', 'text', [
      createTask('A', { children: [createTask('B', { children: [createTask('C', { done: true })] })] }),
    ])
    expect(countTasks(list)).toBe(3)
    expect(countTasks(list, true)).toBe(1)
  })
})

describe('includesDoneByDefault', () => {
  it('includes completed tasks for Skytick backups and lists that are all done', () => {
    const mixed = [createTask('Open'), createTask('Done', { done: true })]
    expect(includesDoneByDefault([createList('Backup', 'skytick', mixed)])).toBe(true)
    expect(includesDoneByDefault([createList('Old', 'csv', [createTask('Done', { done: true })])])).toBe(true)
    expect(includesDoneByDefault([createList('Mixed', 'csv', mixed)])).toBe(false)
  })
})
