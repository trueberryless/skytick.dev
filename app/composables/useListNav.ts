import { useI18n } from 'vue-i18n'
import type { ListRow } from '~/composables/useTodos'
import { STARRED_VIEW } from '~/composables/useTodos'
import { visibilityOf } from '~/utils/home'
import { resolveListIcon } from '~/utils/listIcons'

export const VISIBILITY_ICONS = {
  private: 'i-lucide-lock',
  public: 'i-lucide-lock-open',
  shared: 'i-lucide-users',
} as const

export const STAR_ICONS = { off: 'i-lucide-star', on: 'i-skytick-star-filled' } as const

export function iconOfList(list: ListRow): string {
  return resolveListIcon(list.value.icon) ?? VISIBILITY_ICONS[visibilityOf(list.home)]
}

export interface ListNavItem {
  count: number
  icon: string
  id: string
  name: string
}

export function useListNav() {
  const { t } = useI18n()
  const { activeLists, todos, activeListId, setActiveList, addList } = useTodos()

  const openCounts = computed(() => {
    const counts = new Map<string, number>()
    for (const row of todos.value) {
      if (row.value.done || row.value.parent) continue
      counts.set(row.value.list, (counts.get(row.value.list) ?? 0) + 1)
    }
    return counts
  })

  const starredCount = computed(() => {
    const starred = new Set(todos.value.filter((x) => x.value.starred).map((x) => x.rkey))
    return todos.value.filter(
      (x) => starred.has(x.rkey) && !x.value.done && !(x.value.parent && starred.has(x.value.parent)),
    ).length
  })

  const starred = computed<ListNavItem>(() => ({
    count: starredCount.value,
    icon: STAR_ICONS[activeListId.value === STARRED_VIEW ? 'on' : 'off'],
    id: STARRED_VIEW,
    name: t('lists.starred'),
  }))

  const items = computed<ListNavItem[]>(() =>
    activeLists.value.map((list) => ({
      count: openCounts.value.get(list.rkey) ?? 0,
      icon: iconOfList(list),
      id: list.rkey,
      name: list.value.name,
    })),
  )

  return { activeListId, addList, items, setActiveList, starred }
}
