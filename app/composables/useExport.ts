import { getDb } from '~/utils/db'

export interface SkytickExport {
  app: 'skytick'
  version: 1
  exportedAt: string
  lists: unknown[]
  todos: unknown[]
  recurrences: unknown[]
}

export function useExport() {
  async function build(): Promise<SkytickExport> {
    const db = getDb()
    const [lists, todos, rules] = await Promise.all([db.lists.toArray(), db.todos.toArray(), db.rules.toArray()])
    const strip = (rows: { rkey: string; value: unknown }[]) =>
      rows.map(({ rkey, value }) => ({ rkey, ...(value as object) }))
    return {
      app: 'skytick',
      version: 1,
      exportedAt: new Date().toISOString(),
      lists: strip(lists),
      todos: strip(todos),
      recurrences: strip(rules),
    }
  }

  async function download() {
    const blob = new Blob([JSON.stringify(await build(), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `skytick-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { build, download }
}
