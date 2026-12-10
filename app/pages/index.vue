<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { nextView, VIEWS } from '~/utils/views'

definePageMeta({ gutter: false })
const { t } = useI18n()
useHead(() => ({ title: 'Skytick' }))
const { visited } = useVisited()

const { ready, activeListId, activeLists, addList, setActiveList, todos, toggleStar } = useTodos()
const { focused, focusNear, focusTask } = useFocusedTask()
const toast = useToast()
const { flags, dismiss } = useAdaptive()
const details = useTaskDetails()
const shareDialog = useShareDialog()
const shortcutHelp = useShortcutHelp()
const { device, view } = useViewMode()
const { setPref } = useHistory()
const layoutHint = useLayoutHint()
const boardHint = useBoardHint()
const sidebar = ref<{ startAdd: () => void } | null>(null)
const board = ref<{
  focusComposer: () => void
  focusedListId: () => string | undefined
  startAdd: () => void
  startRename: () => void
  toggle: (rkey: string) => void
} | null>(null)
const chips = ref<{ startAdd: () => void } | null>(null)
const composer = ref<{ focus: () => void } | null>(null)
const list = ref<{ toggle: (rkey: string) => void } | null>(null)
const header = ref<{ startRename: () => void } | null>(null)

const navIds = computed(() => ['starred', ...activeLists.value.map((l) => l.rkey)])

watch(
  [() => activeLists.value.length, ready],
  () => {
    if (ready.value) boardHint.value = activeLists.value.length
  },
  { immediate: true },
)

watch(
  [view, ready],
  () => {
    if (ready.value) layoutHint.value = view.value
  },
  { immediate: true },
)

const focusedRow = computed(() => (focused.value ? todos.value.find((x) => x.rkey === focused.value) : undefined))

watch(
  [focusedRow, view, ready],
  () => {
    if (!ready.value || !focused.value) return
    const row = focusedRow.value
    if (!row) return void focusTask(null, false)
    if (view.value !== 'board' && row.value.list !== activeListId.value) setActiveList(row.value.list)
  },
  { immediate: true },
)

watch(activeListId, (listId, previous) => {
  const row = focusedRow.value
  if (!previous || !row || view.value === 'board') return
  if (row.value.list !== listId) void focusTask(null, false)
})

function zoomFocused() {
  withFocused(async (rkey) => {
    const row = todos.value.find((x) => x.rkey === rkey)
    if (!row) return
    if (view.value !== 'board' && row.value.list !== activeListId.value) setActiveList(row.value.list)
    await focusTask(rkey)
    document.querySelector<HTMLElement>('[data-trail-current]')?.focus()
  })
}

async function zoomOut() {
  const row = focusedRow.value
  if (!row) return
  await focusTask(
    row.value.parent && todos.value.some((x) => x.rkey === row.value.parent) ? row.value.parent : null,
    false,
  )
  focusNear(row.rkey)
}

watch(shortcutHelp, (open) => {
  if (open) dismiss('shortcuts')
})

function focusedTodo(): string | null {
  const el = document.activeElement?.closest<HTMLElement>('[data-todo]')
  return el?.dataset.todo ?? null
}

function move(step: 1 | -1) {
  const boxes = [...document.querySelectorAll<HTMLElement>('main [data-todo] [role="checkbox"]')]
  if (!boxes.length) return
  const current = boxes.findIndex((b) => b.closest('[data-todo]') === document.activeElement?.closest('[data-todo]'))
  const next =
    current === -1 ? (step === 1 ? 0 : boxes.length - 1) : Math.min(Math.max(current + step, 0), boxes.length - 1)
  boxes[next]?.focus()
}

function cycleList(step: 1 | -1) {
  const ids = navIds.value
  const index = ids.indexOf(activeListId.value)
  setActiveList(ids[(index + step + ids.length) % ids.length]!)
}

async function startAddList() {
  if (view.value === 'board') return board.value?.startAdd()
  if (view.value === 'lists') return device.value === 'wide' ? sidebar.value?.startAdd() : chips.value?.startAdd()
  const rkey = await addList(t('lists.newName'))
  if (!rkey) return
  await nextTick()
  header.value?.startRename()
}

function cycleView() {
  const next = nextView(view.value)
  void setPref('view', next)
  toast.add({
    title: t(`settings.views.${next}`),
    description: t(`settings.viewHints.${next}`),
    icon: VIEWS.find((v) => v.id === next)?.icon,
    duration: 2000,
  })
}

function withFocused(run: (rkey: string) => void) {
  const rkey = focusedTodo()
  if (rkey) run(rkey)
}

useShortcuts(
  'todos',
  () => t('shortcuts.groups.todos'),
  () => [
    {
      keys: ['n', '/'],
      label: t('shortcuts.newTodo'),
      run: () => (view.value === 'board' ? board.value?.focusComposer() : composer.value?.focus()),
    },
    { keys: ['j'], label: t('shortcuts.nextTodo'), run: () => move(1) },
    { keys: ['k'], label: t('shortcuts.previousTodo'), run: () => move(-1) },
    {
      keys: ['x'],
      label: t('shortcuts.toggleTodo'),
      run: () => withFocused((rkey) => (view.value === 'board' ? board.value?.toggle(rkey) : list.value?.toggle(rkey))),
      when: () => todos.value.length > 0,
    },
    {
      keys: ['s'],
      label: t('shortcuts.starTodo'),
      run: () => withFocused((rkey) => void toggleStar(rkey)),
      when: () => todos.value.length > 0,
    },
    {
      keys: ['e'],
      label: t('shortcuts.openTodo'),
      run: () => withFocused((rkey) => (details.value = rkey)),
      when: () => todos.value.length > 0,
    },
    {
      keys: ['o'],
      label: t('shortcuts.openAsList'),
      run: zoomFocused,
      when: () => todos.value.length > 0,
    },
    { keys: ['u'], label: t('shortcuts.up'), run: zoomOut, when: () => Boolean(focusedRow.value) },
    { keys: ['l'], label: t('shortcuts.newList'), run: startAddList },
    {
      keys: ['r'],
      label: t('shortcuts.renameList'),
      run: () => (view.value === 'board' ? board.value?.startRename() : header.value?.startRename()),
    },
    {
      keys: ['shift+s'],
      label: t('shortcuts.shareList'),
      run: () =>
        (shareDialog.value = (view.value === 'board' ? board.value?.focusedListId() : undefined) ?? activeListId.value),
    },
    { keys: ['v'], label: t('shortcuts.cycleView'), run: cycleView },
    { keys: [']'], label: t('shortcuts.nextList'), run: () => cycleList(1), when: () => view.value !== 'board' },
    {
      keys: ['['],
      label: t('shortcuts.previousList'),
      run: () => cycleList(-1),
      when: () => view.value !== 'board',
    },
  ],
)
</script>

<template>
  <WelcomeLanding v-if="!visited" />
  <ClientOnly v-else>
    <HomeSkeleton v-if="!ready || !activeListId" :view="layoutHint" :columns="boardHint" />
    <div v-else-if="view === 'board'" class="space-y-5">
      <div class="board-frame" :style="{ '--board-columns': activeLists.length }">
        <BoardView ref="board" />
      </div>
      <SignInPrompt class="board-aside" />
    </div>
    <div v-else :class="view === 'lists' ? 'app-grid' : 'app-focus'">
      <aside v-if="view === 'lists'" class="app-sidebar" :aria-label="$t('lists.label')">
        <ListSidebar ref="sidebar" />
      </aside>

      <div class="min-w-0 space-y-5">
        <ListChips v-if="view === 'lists'" ref="chips" class="md:hidden" />
        <ListHeader
          ref="header"
          :key="`h-${activeListId}`"
          :list-id="activeListId"
          :switcher="view === 'focus'"
          @add-list="startAddList"
        />
        <TaskTrail :list-id="activeListId" />
        <TaskComposer ref="composer" :list-id="activeListId" />
        <TaskList ref="list" :key="activeListId" :list-id="activeListId" />

        <p v-if="flags.shortcutHint" class="list-hint max-md:hidden">
          <UIcon name="i-lucide-keyboard" class="size-3.5" aria-hidden="true" />
          <button type="button" class="hover:text-default" @click="shortcutHelp = true">
            {{ $t('hints.shortcuts') }}
          </button>
          <button
            type="button"
            class="hover:text-default shrink-0 underline underline-offset-2"
            @click="dismiss('shortcuts')"
          >
            {{ $t('hints.dismiss') }}
          </button>
        </p>

        <SignInPrompt />
      </div>
    </div>
    <TaskDetails v-if="ready" />
    <ShareDialog v-if="ready" />
    <template #fallback>
      <HomeSkeleton :view="layoutHint" :columns="boardHint" />
    </template>
  </ClientOnly>
</template>
