import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

function field(page: Page) {
  return page.getByRole('textbox', { name: 'Add a task…' })
}

function plus(page: Page) {
  return page.getByRole('main').getByRole('button', { name: 'Add a task…' })
}

function task(page: Page, text: string) {
  return page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })
}

function addedToast(page: Page) {
  return page.getByRole('region', { name: /Notifications/ }).getByText('Task added', { exact: true })
}

async function addTask(page: Page, text: string) {
  await field(page).fill(text)
  await field(page).press('Enter')
  await expect(task(page, text)).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('No tasks yet')).toBeVisible()
})

test('adds tasks with the plus and stays in the field', async ({ page }) => {
  await plus(page).click()
  await expect(field(page)).toBeFocused()

  for (const text of ['Milk', 'Bread']) {
    await page.keyboard.type(text)
    await expect(task(page, text)).toHaveCount(0)
    await plus(page).click()
    await expect(task(page, text)).toHaveCount(1)
    await expect(field(page)).toBeFocused()
    await expect(field(page)).toHaveValue('')
  }
  await expect(addedToast(page)).toHaveCount(0)
})

test('does not move anything when the plus lights up', async ({ page }) => {
  const before = [await plus(page).boundingBox(), await field(page).boundingBox()]
  await field(page).fill('Milk')
  expect([await plus(page).boundingBox(), await field(page).boundingBox()]).toEqual(before)
})

test('adds the task when the field is left and offers Undo', async ({ page }) => {
  await field(page).fill('Milk')
  await page.getByRole('heading', { name: 'Tasks', level: 1 }).click()
  await expect(task(page, 'Milk')).toHaveCount(1)
  await expect(addedToast(page)).toBeVisible()

  await page
    .getByRole('region', { name: /Notifications/ })
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect(task(page, 'Milk')).toHaveCount(0)
})

test('checks off the task that was clicked while text is waiting', async ({ page }) => {
  await addTask(page, 'Old')
  await addTask(page, 'Older')
  await field(page).pressSequentially('New')
  await task(page, 'Old').click()

  await expect(page.getByRole('button', { name: 'Completed (1)' })).toBeVisible()
  await expect(task(page, 'New')).toHaveAttribute('aria-checked', 'false')
  await expect(task(page, 'Older')).toHaveAttribute('aria-checked', 'false')
  await expect(task(page, 'Old')).toBeHidden()
})

test('adds the task with the keyboard alone', async ({ page }) => {
  await field(page).pressSequentially('Milk')
  await page.keyboard.press('Shift+Tab')
  await expect(plus(page)).toBeFocused()
  await expect(task(page, 'Milk')).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(task(page, 'Milk')).toHaveCount(1)
  await expect(field(page)).toBeFocused()
})

test('throws the text away with Escape', async ({ page }) => {
  await field(page).fill('Milk')
  await field(page).press('Escape')
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).not.toBeFocused()
  await addTask(page, 'Bread')
  await expect(task(page, 'Milk')).toHaveCount(0)
})

test('keeps the text while a date, a repeat and a star are set', async ({ page }) => {
  await field(page).pressSequentially('Dentist')
  await page.getByRole('button', { name: 'Star', exact: true }).click()
  await expect(field(page)).toBeFocused()

  await page.getByRole('button', { name: 'Date', exact: true }).click()
  await page.getByRole('button', { name: 'Tomorrow' }).click()
  await expect(page.getByRole('button', { name: 'Date: Tomorrow' })).toBeFocused()
  await expect(field(page)).toHaveValue('Dentist')

  await page.getByRole('button', { name: 'Date: Tomorrow' }).click()
  await expect(page.getByRole('button', { name: 'Next week' })).toBeVisible()
  await page.locator('body').click({ position: { x: 5, y: 600 } })
  await expect(page.getByRole('button', { name: 'Next week' })).toBeHidden()
  await expect(field(page)).toHaveValue('Dentist')
  await expect(task(page, 'Dentist')).toHaveCount(0)

  await page.locator('body').click({ position: { x: 5, y: 600 } })
  await expect(task(page, 'Dentist')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Unstar “Dentist”' })).toBeVisible()
  await expect(page.locator('[data-todo]').filter({ hasText: 'Dentist' }).getByText('Tomorrow')).toBeVisible()
})

test('adds the task to the list it was typed in', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Lists' })
  await nav.getByRole('button', { name: 'New list' }).click()
  await nav.getByRole('textbox', { name: 'List name' }).fill('Work')
  await nav.getByRole('textbox', { name: 'List name' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()

  await field(page).fill('Report')
  await nav.getByRole('button', { name: /^Tasks/ }).click()
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
  await expect(addedToast(page)).toBeVisible()
  await expect(task(page, 'Report')).toHaveCount(0)
  await nav.getByRole('button', { name: /^Work/ }).click()
  await expect(task(page, 'Report')).toHaveCount(1)
})

test('adds the task when leaving for the settings', async ({ page }) => {
  await field(page).fill('Milk')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  await expect(task(page, 'Milk')).toHaveCount(1)
})

test('adds the text once after the page was closed in the middle of typing', async ({ page }) => {
  await field(page).fill('Milk')
  await page.reload()
  await expect(task(page, 'Milk')).toHaveCount(1)
  await expect(field(page)).toHaveValue('')
  await page.reload()
  await expect(task(page, 'Milk')).toHaveCount(1)
})

test('adds a task to its own column on the board', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('skytick-view', 'board'))
  await page.reload()
  await page.getByRole('button', { name: 'New list' }).click()
  await page.getByRole('textbox', { name: 'List name' }).fill('Work')
  await page.getByRole('textbox', { name: 'List name' }).press('Enter')
  const work = page.getByRole('region', { name: 'Work' })
  const tasks = page.getByRole('region', { name: 'Tasks', exact: true })

  await work.getByRole('textbox', { name: 'Add a task to Work' }).fill('Report')
  await tasks.getByRole('textbox', { name: 'Add a task to Tasks' }).click()
  await expect(work.getByRole('checkbox', { name: /“Report”/ })).toHaveCount(1)
  await page.keyboard.type('Milk')
  await tasks.getByRole('button', { name: 'Add a task to Tasks' }).click()
  await expect(tasks.getByRole('checkbox', { name: /“Milk”/ })).toHaveCount(1)
})

test('adds a subtask that is still in the field when the panel closes', async ({ page }) => {
  await addTask(page, 'Trip')
  await page.getByRole('button', { name: 'Open details for “Trip”' }).click()
  const panel = page.getByRole('dialog', { name: 'Task details' })
  await panel.getByRole('textbox', { name: 'Add a subtask' }).fill('Passport')
  await panel.getByRole('button', { name: 'Add a subtask' }).click()
  await expect(panel.getByRole('checkbox', { name: /“Passport”/ })).toHaveCount(1)
  await panel.getByRole('textbox', { name: 'Add a subtask' }).fill('Tickets')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(task(page, 'Tickets')).toHaveCount(1)
})
