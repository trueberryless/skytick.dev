import { describe, expect, it, vi } from 'vitest'
import { takeParkedDrafts } from '~/utils/parkedDrafts'

describe('takeParkedDrafts', () => {
  it('finds nothing when storage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined)

    expect(takeParkedDrafts(() => true)).toEqual([])
  })
})
