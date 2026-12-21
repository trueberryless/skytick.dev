import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function seriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

for (const path of [
  '/',
  '/login',
  '/settings',
  '/settings?tab=appearance',
  '/settings?tab=data',
  '/translations',
  '/terms',
  '/privacy',
]) {
  test(`${path} has no serious violations`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('main')).toBeVisible()
    await page.waitForTimeout(300)
    expect(await seriousViolations(page)).toEqual([])
  })
}

test('the task list has no serious violations in dark mode', async ({ page }) => {
  await page.goto('/')
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  await field.fill('Something')
  await field.press('Enter')
  await page.getByRole('checkbox', { name: /“Something”/ }).click()
  await page.getByRole('button', { name: /Switch to dark mode/ }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.waitForTimeout(700)
  expect(await seriousViolations(page)).toEqual([])
})

for (const view of ['focus', 'board'] as const) {
  test(`the ${view} view has no serious violations`, async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('skytick-view', value)
    }, view)
    await page.goto('/')
    const ready =
      view === 'board'
        ? page.getByRole('region', { name: 'Tasks', exact: true }).first()
        : page.getByRole('button', { name: 'Switch list' })
    await expect(ready).toBeVisible()
    expect(await seriousViolations(page)).toEqual([])
  })
}
