import { adaptiveFlags } from '~/utils/adaptive'

export function useAdaptive() {
  const { activeLists, todos, rules, created } = useTodos()
  const loggedIn = useIsLoggedIn()
  const dismissed = useLocalStorage<string[]>('skytick-dismissed-hints', [])

  const flags = computed(() =>
    adaptiveFlags({
      lists: activeLists.value.length,
      rules: rules.value.length,
      todos: todos.value.length,
      created: created.value,
      loggedIn: loggedIn.value,
      dismissed: dismissed.value,
    }),
  )

  function dismiss(id: string) {
    if (!dismissed.value.includes(id)) dismissed.value = [...dismissed.value, id]
  }

  return { flags, dismiss }
}
