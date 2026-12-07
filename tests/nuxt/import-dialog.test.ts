import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImportDialog from '~/components/ImportDialog.vue'
import { createList, createTask } from '~/utils/import/values'
import type { ImportResult } from '~/utils/import/types'
import '../support/reset'

const { read, run } = vi.hoisted(() => ({ read: vi.fn(), run: vi.fn() }))

mockNuxtImport('useImport', () => () => ({
  plan: () => ({ lists: [], reopen: [], rules: [], skipped: 0, todos: [{ rkey: 'a', value: {} }] }),
  read,
  run,
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function result(name: string): ImportResult {
  return { lists: [createList(name, 'text', [createTask('One')])], unreadable: [] }
}

async function continueWith(text: string) {
  const field = document.querySelector<HTMLTextAreaElement>('textarea')!
  field.value = text
  field.dispatchEvent(new Event('input'))
  await nextTick()
  document.querySelector<HTMLFormElement>('[role="dialog"] form')!.requestSubmit()
  await nextTick()
}

let unmount: (() => void) | undefined

async function mountDialog() {
  useImportDialog().value = true
  const wrapper = await mountSuspended(ImportDialog)
  unmount = () => wrapper.unmount()
}

afterEach(async () => {
  useImportDialog().value = false
  await nextTick()
  unmount?.()
  read.mockReset()
  run.mockReset()
})

describe('ImportDialog', () => {
  it('ignores a read that finishes after the dialog was closed and opened again', async () => {
    await mountDialog()
    const open = useImportDialog()
    const slow = deferred<ImportResult>()
    read.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(result('Fresh'))

    await continueWith('Old')
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    await continueWith('New')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Fresh'))
    slow.resolve(result('Stale'))
    await slow.promise
    await nextTick()

    expect(document.body.textContent).toContain('Fresh')
    expect(document.body.textContent).not.toContain('Stale')
  })

  it('keeps the dialog open and shows an error when reading fails', async () => {
    await mountDialog()
    read.mockRejectedValueOnce(new Error('broken'))
    await continueWith('Anything')
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    await nextTick()
    expect(useImportDialog().value).toBe(true)
    expect(document.querySelector('textarea')!.value).toBe('Anything')
  })

  it('does not close a newer dialog when an earlier import finishes late', async () => {
    await mountDialog()
    const open = useImportDialog()
    const slow = deferred<{ todos: unknown[] }>()
    read.mockResolvedValue(result('Trip'))
    run.mockReturnValueOnce(slow.promise)

    await continueWith('Old')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Trip'))
    const importButton = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) =>
      b.textContent?.includes('Import 1 task'),
    )!
    importButton.click()
    await vi.waitFor(() => expect(run).toHaveBeenCalled())
    open.value = false
    await nextTick()
    open.value = true
    await nextTick()
    await continueWith('New')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    slow.resolve({ todos: [] })
    await slow.promise
    await nextTick()

    expect(open.value).toBe(true)
  })
})
