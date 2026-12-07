<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ImportedList, ImportedTask, ImportResult, ImportSource } from '~/utils/import/types'

const SOURCE_NAMES: Record<ImportSource, string> = {
  csv: 'CSV',
  'google-keep': 'Google Keep',
  'google-tasks': 'Google Tasks',
  ical: 'iCalendar',
  omnifocus: 'OmniFocus',
  'remember-the-milk': 'Remember The Milk',
  skytick: 'Skytick',
  text: '',
  ticktick: 'TickTick',
  todoist: 'Todoist',
}
const APPS = [
  { key: 'todoist', name: 'Todoist' },
  { key: 'microsoftTodo', name: 'Microsoft To Do' },
  { key: 'googleTasks', name: 'Google Tasks' },
  { key: 'appleReminders', name: 'Apple Reminders' },
  { key: 'ticktick', name: 'TickTick' },
  { key: 'things', name: 'Things' },
  { key: 'anydo', name: 'Any.do' },
  { key: 'googleKeep', name: 'Google Keep' },
  { key: 'rememberTheMilk', name: 'Remember The Milk' },
  { key: 'omnifocus', name: 'OmniFocus' },
  { key: 'skytick', name: 'Skytick' },
] as const

const { t } = useI18n()
const toast = useToast()
const open = useImportDialog()
const { plan, read, run } = useImport()

const files = ref<File[]>([])
const pasted = ref('')
const dragging = ref(false)
const busy = ref(false)
const result = ref<ImportResult | null>(null)
const selected = ref<Set<number>>(new Set())
const includeDone = ref(false)
const merge = ref(true)
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')

const canRead = computed(() => files.value.length > 0 || pasted.value.trim() !== '')
const chosenLists = computed(() => result.value?.lists.filter((_, i) => selected.value.has(i)) ?? [])
const preview = computed(() =>
  chosenLists.value.length ? plan(chosenLists.value, { includeDone: includeDone.value, merge: merge.value }) : null,
)
const doneCount = computed(() => chosenLists.value.reduce((sum, list) => sum + countTasks(list, true), 0))

let session = 0

watch(open, (value) => {
  session++
  busy.value = false
  if (value) return
  files.value = []
  pasted.value = ''
  result.value = null
})

function countTasks(list: ImportedList, onlyDone = false): number {
  return countIn(list.tasks, onlyDone)
}

function countIn(tasks: ImportedTask[], onlyDone: boolean): number {
  return tasks.reduce((sum, task) => sum + (!onlyDone || task.done ? 1 : 0) + countIn(task.children, onlyDone), 0)
}

function sourceLabel(list: ImportedList): string {
  return SOURCE_NAMES[list.source] || t('import.plainText')
}

function addFiles(list: FileList | null | undefined) {
  if (!list?.length) return
  files.value = [...files.value, ...Array.from(list)]
}

function removeFile(index: number) {
  files.value = files.value.filter((_, i) => i !== index)
  if (fileInput.value) fileInput.value.value = ''
}

function dropFiles(event: DragEvent) {
  dragging.value = false
  addFiles(event.dataTransfer?.files)
}

function toggleList(index: number) {
  const next = new Set(selected.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  selected.value = next
}

async function readInput() {
  const current = session
  busy.value = true
  try {
    const next = await read(files.value, pasted.value, t('import.pastedName'))
    if (current !== session) return
    result.value = next
    selected.value = new Set(next.lists.map((_, i) => i))
    includeDone.value = next.lists.every(
      (list) => list.source === 'skytick' || countTasks(list) === countTasks(list, true),
    )
  } catch (error) {
    if (current === session) toast.add({ title: t('import.error'), description: String(error), color: 'error' })
  } finally {
    if (current === session) busy.value = false
  }
}

async function runImport() {
  busy.value = true
  try {
    const done = await run(chosenLists.value, { includeDone: includeDone.value, merge: merge.value })
    toast.add({
      title: t('import.doneTitle'),
      description: t('import.tasks', { count: done.todos.length }, done.todos.length),
      icon: 'i-lucide-check',
      color: 'success',
    })
    open.value = false
  } catch (error) {
    toast.add({ title: t('import.error'), description: String(error), color: 'error' })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="$t('import.title')"
    :description="$t('import.description')"
    :ui="{ header: 'pe-12 sm:pe-12' }"
  >
    <template #body>
      <form v-if="!result" class="space-y-5" @submit.prevent="readInput">
        <label
          class="import-drop"
          :class="{ 'import-drop-active': dragging }"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="dropFiles"
        >
          <input
            ref="fileInput"
            type="file"
            class="sr-only"
            multiple
            accept=".json,.csv,.tsv,.ics,.ical,.txt,.md,.markdown,.zip,application/json,text/csv,text/calendar,text/plain,application/zip"
            @change="addFiles(($event.target as HTMLInputElement).files)"
          />
          <UIcon name="i-lucide-file-up" class="text-muted size-6" aria-hidden="true" />
          <span class="text-sm">
            <span class="font-medium text-(--accent)">{{ $t('import.choose') }}</span>
            {{ $t('import.drop') }}
          </span>
          <span class="text-muted text-xs">{{ $t('import.formats') }}</span>
        </label>

        <ul v-if="files.length" class="space-y-1" :aria-label="$t('import.files')">
          <li v-for="(file, index) in files" :key="`${file.name}-${index}`" class="flex items-center gap-2 text-sm">
            <UIcon name="i-lucide-file" class="text-muted size-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              :aria-label="$t('import.removeFile', { name: file.name })"
              @click="removeFile(index)"
            />
          </li>
        </ul>

        <UFormField :label="$t('import.paste')">
          <UTextarea
            v-model="pasted"
            class="w-full"
            :rows="3"
            autoresize
            :maxrows="8"
            :placeholder="$t('import.pastePlaceholder')"
          />
        </UFormField>

        <details class="import-help">
          <summary class="flex items-center gap-1.5 text-sm font-medium">
            <UIcon name="i-lucide-chevron-right" class="import-help-icon size-4" aria-hidden="true" />
            {{ $t('import.help') }}
          </summary>
          <dl class="mt-3 space-y-2 text-sm">
            <div v-for="app in APPS" :key="app.key">
              <dt class="font-medium">{{ app.name }}</dt>
              <dd class="text-muted">{{ $t(`import.hints.${app.key}`) }}</dd>
            </div>
            <div>
              <dt class="font-medium">{{ $t('import.otherApps') }}</dt>
              <dd class="text-muted">{{ $t('import.hints.other') }}</dd>
            </div>
          </dl>
        </details>

        <div class="flex justify-end">
          <UButton type="submit" :label="$t('import.read')" :loading="busy" :disabled="!canRead" />
        </div>
      </form>

      <div v-else class="space-y-5">
        <UAlert
          v-if="result.unreadable.length"
          color="warning"
          variant="subtle"
          icon="i-lucide-file-warning"
          :title="$t('import.unreadable', { files: result.unreadable.join(', ') })"
        />
        <p v-if="!result.lists.length" class="text-muted text-sm" role="status">{{ $t('import.nothing') }}</p>

        <fieldset v-else class="min-w-0 space-y-2">
          <legend class="mb-2 text-sm font-medium">{{ $t('import.lists') }}</legend>
          <label
            v-for="(list, index) in result.lists"
            :key="index"
            class="share-option items-center"
            :class="{ 'share-option-active': selected.has(index) }"
          >
            <UCheckbox :model-value="selected.has(index)" @update:model-value="toggleList(index)" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium">{{ list.name }}</span>
              <span class="text-muted block text-xs">
                {{ $t('import.tasks', { count: countTasks(list) }, countTasks(list)) }} · {{ sourceLabel(list) }}
              </span>
            </span>
          </label>
        </fieldset>

        <div v-if="result.lists.length" class="border-default divide-default divide-y rounded-lg border">
          <SettingsRow
            v-model="includeDone"
            flush
            :title="$t('import.includeDone')"
            :disabled="doneCount === 0"
            :description="$t('import.tasks', { count: doneCount }, doneCount)"
          />
          <SettingsRow v-model="merge" flush :title="$t('import.merge')" :description="$t('import.mergeHint')" />
        </div>

        <div class="flex items-center justify-between gap-3">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-arrow-left"
            :label="$t('common.back')"
            :disabled="busy"
            @click="result = null"
          />
          <UButton
            v-if="result.lists.length"
            icon="i-lucide-import"
            :label="$t('import.confirm', { count: preview?.todos.length ?? 0 }, preview?.todos.length ?? 0)"
            :loading="busy"
            :disabled="!preview || preview.todos.length + preview.rules.length === 0"
            @click="runImport"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
