import { test as base, expect } from '@playwright/test'

const LOCAL = new Set(['127.0.0.1', 'localhost'])

export const test = base.extend({
  page: async ({ page }, use) => {
    const waitForHydration = () =>
      page.waitForFunction(() => {
        const app = (window as unknown as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.()
        return app ? !app.isHydrating : true
      })
    const goto = page.goto.bind(page)
    const reload = page.reload.bind(page)
    page.goto = async (url, options) => {
      const response = await goto(url, options)
      await waitForHydration()
      return response
    }
    page.reload = async (options) => {
      const response = await reload(options)
      await waitForHydration()
      return response
    }
    await page.context().addCookies([{ name: 'skytick-visited', value: '1', url: 'http://127.0.0.1:3100' }])
    await page.route(
      (url) => !LOCAL.has(url.hostname),
      (route) => route.abort(),
    )
    await use(page)
  },
})

export { expect }
