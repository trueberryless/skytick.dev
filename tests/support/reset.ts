import { afterEach, beforeEach, vi } from 'vitest'
import { _setAirspace } from '~/composables/useAirspace'
import { _resetSyncState } from '~/composables/useSync'
import { _setSharedBackend } from '~/utils/shared-backend'
import { clearLocalData } from '~/utils/db'

beforeEach(async () => {
  await clearLocalData()
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  _setAirspace(null)
  _setSharedBackend(null)
  _resetSyncState()
  clearNuxtState()
  vi.unstubAllGlobals()
})
