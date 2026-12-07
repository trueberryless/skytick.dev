import { dayKey } from '~/utils/day'
import { parseImport } from '~/utils/import/parse'
import type { ImportOptions, ImportPlan } from '~/utils/import/plan'
import { planImport } from '~/utils/import/plan'
import type { ImportedList, ImportFile, ImportResult } from '~/utils/import/types'
import { stamp } from '~/utils/records'
import { newRkey } from '~/utils/recurrence'

export function useImportDialog() {
  return useState('skytick-import', () => false)
}

export function useImport() {
  const { activeLists, importPlan, rules, todos } = useTodos()

  async function read(files: File[], pasted: string, pastedName: string): Promise<ImportResult> {
    const inputs: ImportFile[] = await Promise.all(
      files.map(async (file) => ({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) })),
    )
    if (pasted.trim()) inputs.push({ name: pastedName, data: pasted })
    return parseImport(inputs)
  }

  function plan(lists: ImportedList[], options: ImportOptions, now = new Date()): ImportPlan {
    return planImport(lists, options, {
      lists: activeLists.value,
      newRkey,
      now: stamp(),
      rules: rules.value,
      today: dayKey(now),
      todos: todos.value,
    })
  }

  async function run(lists: ImportedList[], options: ImportOptions): Promise<ImportPlan> {
    const result = plan(lists, options)
    if (result.lists.length || result.todos.length || result.rules.length || result.reopen.length)
      await importPlan(result)
    return result
  }

  return { plan, read, run }
}
