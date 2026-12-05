<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { dayKey } from '~/utils/day'
import { compareTasks, dueKind, formatDue } from '~/utils/due'
import { resolveListIcon } from '~/utils/listIcons'
import type { ListValue, TodoValue } from '~/utils/records'
import { normalizeList, normalizeTodo } from '~/utils/records'

const { t } = useI18n()
const route = useRoute()
const { current } = useLocale()
const { load, profileOf } = useProfiles()

const actor = computed(() => String(route.params.actor ?? ''))
const rkey = computed(() => String(route.params.list ?? ''))
const state = ref<'loading' | 'ready' | 'missing'>('loading')
const list = ref<ListValue | null>(null)
const tasks = ref<{ rkey: string; value: TodoValue }[]>([])
const ownerDid = ref('')

useHead(() => ({ title: list.value ? `${list.value.name} · Skytick` : 'Skytick' }))

const owner = computed(() => (ownerDid.value ? profileOf(ownerDid.value) : undefined))
const ownerName = computed(() => owner.value?.displayName || `@${owner.value?.handle ?? actor.value}`)
const known = computed(() => new Set(tasks.value.map((x) => x.rkey)))
const open = computed(() =>
  tasks.value
    .filter((x) => !x.value.done && (!x.value.parent || !known.value.has(x.value.parent)))
    .sort((a, b) => compareTasks('manual', a.value, b.value)),
)
const done = computed(() => tasks.value.filter((x) => x.value.done && !x.value.parent))

onMounted(async () => {
  try {
    const client = readAirspace(actor.value)
    const record = await client.list.get(rkey.value)
    if (!record) {
      state.value = 'missing'
      return
    }
    list.value = normalizeList(record.value)
    ownerDid.value = (await client.identity()).did
    void load([ownerDid.value])
    const todos = await client.todo.list()
    tasks.value = todos
      .map((x) => ({ rkey: x.rkey, value: normalizeTodo(x.value) }))
      .filter((x) => x.value.list === rkey.value)
    state.value = 'ready'
  } catch (err) {
    console.error('[skytick] failed to load public list', err)
    state.value = 'missing'
  }
})

function childrenOf(parent: string) {
  return tasks.value.filter((x) => x.value.parent === parent).sort((a, b) => compareTasks('manual', a.value, b.value))
}

function dueLabel(value: TodoValue): string {
  if (!value.dueOn) return ''
  const kind = dueKind(value.dueOn, dayKey(new Date()))
  if (kind === 'today') return t('due.today')
  if (kind === 'tomorrow') return t('due.tomorrow')
  return formatDue(value.dueOn, current.value, new Date())
}
</script>

<template>
  <div class="mx-auto w-full max-w-2xl space-y-6">
    <ClientOnly>
      <template v-if="state === 'ready' && list">
        <header class="space-y-3">
          <div class="text-muted flex items-center gap-2 text-sm">
            <UAvatar :src="owner?.avatar" :alt="ownerName" size="2xs" icon="i-lucide-user" />
            <span class="truncate">{{ $t('publicList.by', { name: ownerName }) }}</span>
            <span aria-hidden="true">·</span>
            <span class="inline-flex items-center gap-1">
              <UIcon :name="VISIBILITY_ICONS.public" class="size-3.5" aria-hidden="true" />
              {{ $t('share.public') }}
            </span>
          </div>
          <div class="flex items-center gap-3">
            <span class="grid size-5 shrink-0 place-items-center text-(--accent)" aria-hidden="true">
              <UIcon :name="resolveListIcon(list.icon) ?? VISIBILITY_ICONS.public" class="size-5" />
            </span>
            <h1 class="min-w-0 text-3xl font-semibold tracking-tight wrap-break-word">{{ list.name }}</h1>
          </div>
        </header>

        <ul v-if="open.length" class="space-y-0.5" role="list">
          <li v-for="task in open" :key="task.rkey">
            <div class="public-row">
              <span class="public-dot" aria-hidden="true" />
              <div class="min-w-0 flex-1">
                <p class="wrap-break-word">{{ task.value.text }}</p>
                <p v-if="task.value.notes" class="text-muted mt-0.5 text-sm wrap-break-word whitespace-pre-line">
                  {{ task.value.notes }}
                </p>
                <p v-if="task.value.dueOn || task.value.link" class="task-meta">
                  <span v-if="task.value.dueOn" class="task-chip">
                    <UIcon name="i-lucide-calendar" class="size-3.5" aria-hidden="true" />
                    {{ dueLabel(task.value) }}
                  </span>
                  <a
                    v-if="task.value.link"
                    :href="task.value.link"
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    class="task-chip task-link"
                  >
                    <UIcon name="i-lucide-link" class="size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">{{ task.value.link }}</span>
                  </a>
                </p>
              </div>
            </div>
            <ul v-if="childrenOf(task.rkey).length" class="ps-8" role="list">
              <li v-for="child in childrenOf(task.rkey)" :key="child.rkey" class="public-row py-1.5">
                <span class="public-dot mt-0" :class="{ 'public-dot-done': child.value.done }" aria-hidden="true" />
                <span class="min-w-0 flex-1 text-sm" :class="{ 'text-muted line-through': child.value.done }">
                  {{ child.value.text }}
                </span>
              </li>
            </ul>
          </li>
        </ul>
        <p v-else class="text-muted py-8 text-center text-sm">{{ $t('publicList.empty') }}</p>

        <p v-if="done.length" class="text-muted text-sm">{{ $t('publicList.done', done.length) }}</p>

        <div class="border-default flex flex-wrap items-center justify-between gap-3 border-t pt-6">
          <p class="text-muted text-sm">{{ $t('publicList.cta') }}</p>
          <UButton to="/" trailing-icon="i-lucide-arrow-right" :label="$t('welcome.open')" />
        </div>
      </template>

      <div v-else-if="state === 'missing'" class="space-y-4 py-16 text-center">
        <UIcon name="i-lucide-list-x" class="text-dimmed mx-auto size-10" aria-hidden="true" />
        <h1 class="text-xl font-semibold">{{ $t('publicList.missing') }}</h1>
        <p class="text-muted text-sm">{{ $t('publicList.missingBody') }}</p>
        <UButton to="/" color="neutral" variant="subtle" :label="$t('join.back')" />
      </div>

      <TaskSkeleton v-else />
      <template #fallback>
        <TaskSkeleton />
      </template>
    </ClientOnly>
  </div>
</template>
