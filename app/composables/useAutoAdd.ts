import type { AddTodoOptions } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { takeParkedDrafts } from '~/utils/parkedDrafts'

export interface TaskTarget {
  listId: string
  parent?: string
}

export function useAutoAdd() {
  const { t } = useNuxtApp().$i18n
  const toast = useToast()
  const { activeLists, addTodo, discardAdded, todos } = useTodos()

  function hasList(listId?: string): boolean {
    return listId === STARRED_VIEW || activeLists.value.some((l) => l.rkey === listId)
  }

  function hasTarget({ listId, parent }: TaskTarget): boolean {
    if (!hasList(listId)) return false
    return !parent || todos.value.some((x) => x.rkey === parent && x.value.list === listId)
  }

  async function autoAdd(text: string, options: AddTodoOptions) {
    const rkey = await addTodo(text, options)
    if (!rkey) return
    toast.add({
      title: t('todo.added'),
      description: text.trim(),
      icon: 'i-lucide-check',
      duration: 5000,
      actions: [{ label: t('history.undo'), icon: 'i-lucide-undo-2', onClick: () => void discardAdded(rkey) }],
    })
  }

  async function addParkedDrafts() {
    for (const { options, text } of takeParkedDrafts((draft) => hasList(draft.options.listId))) {
      const { listId = '', parent } = options
      await autoAdd(text, hasTarget({ listId, parent }) ? options : { ...options, parent: undefined })
    }
  }

  return { addParkedDrafts, autoAdd, hasTarget }
}
