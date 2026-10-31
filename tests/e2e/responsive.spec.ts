import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

test('the app fits a phone without horizontal scrolling', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('settings fit a phone', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('phones get a bottom navigation instead of the footer', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main navigation' }).last()
  await expect(nav.getByRole('link', { name: 'Tasks' })).toBeVisible()
  await expect(page.getByRole('contentinfo')).toBeHidden()
  await nav.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
})

test('legal pages are reachable from the settings on a phone', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Privacy' }).click()
  await expect(page.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible()
})

test('the welcome page links to terms and privacy on a phone', async ({ browser }) => {
  const context = await browser.newContext({ ...(await import('@playwright/test')).devices['Pixel 7'] })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Terms' })).toBeVisible()
  await context.close()
})

async function addTasks(page: Page, texts: string[]) {
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  for (const text of texts) {
    await field.fill(text)
    await field.press('Enter')
    await expect(page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })).toBeVisible()
  }
  await field.blur()
}

function taskNames(page: Page) {
  return page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')))
}

test('reorders a task by holding it and moving the finger', async ({ page }) => {
  await page.goto('/')
  await addTasks(page, ['First', 'Second', 'Third'])
  await expect.poll(() => taskNames(page)).toEqual(['“Third”', '“Second”', '“First”'].map(expect.stringContaining))

  const third = (await page.getByText('Third', { exact: true }).boundingBox())!
  const x = third.x + third.width / 2
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })

  await touch('touchStart', third.y + third.height / 2)
  await expect(page.locator('.todo-lifted')).toHaveCount(1)
  const first = (await page.getByText('First', { exact: true }).boundingBox())!
  const target = first.y + first.height / 2 + 10
  for (let y = third.y + third.height / 2; y <= target; y += 8) await touch('touchMove', y)
  await touch('touchMove', target)
  await touch('touchEnd', target)

  await expect.poll(() => taskNames(page)).toEqual(['“Second”', '“First”', '“Third”'].map(expect.stringContaining))
  await expect(page.getByRole('checkbox', { name: /“Third”/ })).toHaveAttribute('aria-checked', 'false')
})

test('a quick swipe over a task scrolls instead of lifting it', async ({ page }) => {
  await page.goto('/')
  await addTasks(page, ['Only'])
  const box = (await page.getByText('Only', { exact: true }).boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const point = (y: number) => [{ x: box.x + box.width / 2, y }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(box.y) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(box.y + 40) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('.todo-lifted')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /“Only”/ })).toHaveAttribute('aria-checked', 'false')
})

test('the undo buttons sit above the bottom navigation and fade out the list behind them', async ({ page }) => {
  await page.goto('/')
  await addTasks(
    page,
    Array.from({ length: 16 }, (_, i) => `Task ${i + 1}`),
  )
  const nav = (await page.getByRole('navigation', { name: 'Main navigation' }).last().boundingBox())!
  const history = page.getByRole('group', { name: 'History' })
  const viewport = page.viewportSize()!

  const bar = (await history.boundingBox())!
  expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y)
  expect(bar.y + bar.height).toBeGreaterThan(nav.y - 32)
  expect(bar.x + bar.width).toBeLessThanOrEqual(viewport.width)
  const fade = await history.evaluate((el) => getComputedStyle(el.closest('[data-dock]')!).backgroundImage)
  expect(fade).toContain('linear-gradient')

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = page.getByText('Task 1', { exact: true })
  await expect(last).toBeInViewport()
  const lastBox = (await last.boundingBox())!
  const settled = (await history.boundingBox())!
  expect(lastBox.y + lastBox.height).toBeLessThan(settled.y)
})
