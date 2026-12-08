import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import DeviceOnly from '~/components/DeviceOnly.vue'
import ViewPicker from '~/components/ViewPicker.vue'
import { signIn } from '../support/session'
import '../support/reset'

describe('ViewPicker', () => {
  it('offers the three views with a preview and switches the view of this device', async () => {
    const wrapper = await mountSuspended(ViewPicker)
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios.map((radio) => radio.attributes('aria-label'))).toEqual(['Focus', 'Lists', 'Board'])
    expect(wrapper.findAll('.vp')).toHaveLength(3)
    expect(wrapper.find('.view-option-active').text()).toContain('Lists')

    await radios[2]!.setValue(true)

    expect(localStorage.getItem('skytick-view')).toBe('board')
    expect(wrapper.find('.view-option-active').text()).toContain('Every list side by side')
  })
})

describe('DeviceOnly', () => {
  it('marks a setting as local only when the other settings sync', async () => {
    expect((await mountSuspended(DeviceOnly)).text()).toBe('')
    signIn()
    useHydrated().value = true
    useSpacesSupport().supported.value = true
    expect((await mountSuspended(DeviceOnly)).text()).toBe('This device')
  })
})
