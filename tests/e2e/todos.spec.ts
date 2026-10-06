import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function addTask(page: Page, text: string) {
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  await field.fill(text)
  await field.press('Enter')
  await expect(page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeVisible()
  await expect(page.getByText('No tasks yet. Add one above.')).toBeVisible()
})

test('adds, checks off, unchecks and clears tasks', async ({ page }) => {
  await addTask(page, 'Buy milk')
  await addTask(page, 'Call mom')

  const milk = page.getByRole('checkbox', { name: /“Buy milk”/ })
  await milk.click()
  await expect(page.getByRole('checkbox', { name: /“Buy milk”.*not done/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('status').filter({ hasText: 'Done: Buy milk' })).toBeAttached()

  await page.getByRole('button', { name: 'Clear 1 completed' }).click()
  await expect(page.getByText('Buy milk', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Call mom')).toBeVisible()
})

test('keeps tasks after a reload', async ({ page }) => {
  await addTask(page, 'Persistent')
  await page.reload()
  await expect(page.getByText('Persistent')).toBeVisible()
})

test('edits a task through its menu', async ({ page }) => {
  await addTask(page, 'Typo')
  await page.getByRole('button', { name: 'Actions for Typo' }).click()
  await page.getByRole('menuitem', { name: 'Edit task' }).click()
  const input = page.getByRole('textbox', { name: 'Edit task' })
  await input.fill('Fixed')
  await input.press('Enter')
  await expect(page.getByText('Fixed')).toBeVisible()
})

test('only shows lists once a second list exists', async ({ page }) => {
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await page.getByRole('button', { name: 'New list' }).click()
  await page.getByRole('textbox', { name: 'List name' }).fill('Work')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tablist')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Work' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: /Tasks/ })).toBeVisible()
})

test('creates a recurring task and reveals the recurring section', async ({ page }) => {
  await expect(page.getByText(/recurring task/)).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Add a task…' }).fill('Water plants')
  await page.getByRole('button', { name: 'Repeat' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Add task' }).click()
  await expect(page.getByRole('checkbox', { name: /“Water plants”/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 recurring task' })).toBeVisible()
})

test('introduces hints gradually', async ({ page }) => {
  await expect(page.getByText(/Tasks can repeat|Press \? to see/)).toHaveCount(0)
  await addTask(page, 'one')
  await addTask(page, 'two')
  await expect(page.getByText('Tasks can repeat.')).toBeVisible()
  await addTask(page, 'three')
  await expect(page.getByText('Press ? to see keyboard shortcuts.')).toBeVisible()
})

test('supports keyboard shortcuts', async ({ page }) => {
  await addTask(page, 'First')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('j')
  await expect(page.getByRole('checkbox', { name: /“First”/ })).toBeFocused()
  await page.keyboard.press('x')
  await expect(page.getByRole('checkbox', { name: /“First”.*not done/ })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('n')
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeFocused()
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await addTask(page, 'Calm')
  await page.getByRole('checkbox', { name: /“Calm”/ }).click()
  const duration = await page
    .locator('.tick-box')
    .first()
    .evaluate((el) => getComputedStyle(el).animationDuration)
  expect(parseFloat(duration)).toBeLessThan(0.01)
})

test('works offline after the first load', async ({ page, context }) => {
  await addTask(page, 'Before')
  await context.setOffline(true)
  await addTask(page, 'While offline')
  await expect(page.getByText('While offline')).toBeVisible()
})

test('shows the landing page only on the first visit', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'A calm place for your tasks.' })).toBeVisible()
  await page.getByRole('button', { name: 'Start using Skytick' }).click()
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeVisible()
  await context.close()
})

test('hides completed tasks without deleting them', async ({ page }) => {
  await addTask(page, 'Keep')
  await addTask(page, 'Finished')
  await page.getByRole('checkbox', { name: /“Finished”/ }).click()
  await page.getByRole('button', { name: 'Hide completed' }).click()
  await expect(page.getByRole('checkbox', { name: /“Finished”/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Show completed \(1\)/ }).click()
  await expect(page.getByRole('checkbox', { name: /“Finished”/ })).toBeVisible()
})

test('keeps a weekly recurring task after a reload', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Add a task…' }).fill('Weekly review')
  await page.getByRole('button', { name: 'Repeat' }).click()
  await page.getByRole('radio', { name: 'Weekly' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Add task' }).click()
  await expect(page.getByRole('checkbox', { name: /“Weekly review”/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: /“Weekly review”/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 recurring task' })).toBeVisible()
})
