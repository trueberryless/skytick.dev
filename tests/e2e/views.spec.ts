import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

function column(page: Page, name: string) {
  return page.locator('[data-board-column]').filter({ has: page.getByRole('heading', { name, level: 2 }) })
}

async function addList(page: Page, name: string) {
  await page.getByRole('button', { name: 'Switch list' }).click()
  await page.getByRole('menuitem', { name: 'New list' }).click()
  const rename = page.getByRole('textbox', { name: 'Rename list' })
  await rename.fill(name)
  await rename.press('Enter')
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
}

async function chooseView(page: Page, wide: string, compact = wide) {
  await page.goto('/settings')
  const option = page.getByRole('radio', { name: `${wide} on larger screens, ${compact} on phones` })
  await option.check({ force: true })
  await expect(option).toBeChecked()
}

test('starts in the lists view', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Lists' })).toBeVisible()
})

test('switches lists from the title in the focus view', async ({ page }) => {
  await chooseView(page, 'Focus')
  await page.goto('/')
  await addList(page, 'Groceries')
  await expect(page.getByRole('complementary', { name: 'Lists' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Switch list' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Tasks' }).click()

  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
})

test('shows every list side by side on the board', async ({ page }) => {
  await chooseView(page, 'Board')
  await page.goto('/')
  await page.getByRole('button', { name: 'New list' }).click()
  const name = page.getByRole('textbox', { name: 'List name' })
  await name.fill('Groceries')
  await name.press('Enter')

  const tasks = column(page, 'Tasks')
  const groceries = column(page, 'Groceries')
  await expect(tasks).toBeVisible()
  await expect(groceries).toBeVisible()

  const field = groceries.getByRole('textbox', { name: 'Add a task to Groceries' })
  await field.fill('Oat milk')
  await field.press('Enter')
  await expect(groceries.getByRole('checkbox', { name: /“Oat milk”/ })).toBeVisible()
  await expect(tasks.getByRole('checkbox')).toHaveCount(0)
})

test('moves tasks and lists on the board with the keyboard', async ({ page }) => {
  await chooseView(page, 'Board')
  await page.goto('/')
  await page.getByRole('button', { name: 'New list' }).click()
  const name = page.getByRole('textbox', { name: 'List name' })
  await name.fill('Groceries')
  await name.press('Enter')
  const tasks = column(page, 'Tasks')
  const groceries = column(page, 'Groceries')
  const field = tasks.getByRole('textbox', { name: 'Add a task to Tasks' })
  await field.fill('Bread')
  await field.press('Enter')

  await tasks.getByRole('button', { name: 'Reorder Bread' }).focus()
  await page.keyboard.press('ArrowRight')

  await expect(groceries.getByRole('checkbox', { name: /“Bread”/ })).toBeVisible()
  await expect(tasks.getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Bread moved to Groceries.' })).toBeAttached()

  await groceries.getByRole('button', { name: 'Reorder Groceries' }).focus()
  await page.keyboard.press('ArrowLeft')

  await expect(page.locator('[data-board-column]').first()).toHaveAttribute('aria-label', 'Groceries')
  await expect(page.getByRole('status').filter({ hasText: 'Groceries moved to position 1 of 2.' })).toBeAttached()
  await page.reload()
  await expect(page.locator('[data-board-column]').first()).toHaveAttribute('aria-label', 'Groceries')
})

test('opens a gap where a dragged task will land and highlights it afterwards', async ({ page }) => {
  await chooseView(page, 'Board')
  await page.goto('/')
  await page.getByRole('button', { name: 'New list' }).click()
  const name = page.getByRole('textbox', { name: 'List name' })
  await name.fill('Later')
  await name.press('Enter')
  const tasks = column(page, 'Tasks')
  const later = column(page, 'Later')
  for (const [list, text] of [
    [later, 'First later'],
    [later, 'Top later'],
    [tasks, 'Plan the trip'],
  ] as const) {
    const field = list.getByRole('textbox', { name: /Add a task to/ })
    await field.fill(text)
    await field.press('Enter')
  }

  const row = tasks.getByRole('checkbox', { name: /“Plan the trip”/ })
  await row.hover()
  const handle = (await tasks.getByRole('button', { name: 'Reorder Plan the trip' }).boundingBox())!
  const second = (await later.getByRole('checkbox', { name: /“First later”/ }).boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(second.x + 40, second.y + 2, { steps: 12 })
  await expect(later).toHaveClass(/board-column-drop/)
  await expect(page.locator('.board')).toHaveClass(/board-dragging/)
  const shifted = later.locator('[data-open-tasks] > .task-item').nth(1)
  await expect(shifted).toHaveAttribute('style', /translate: 0px [1-9][\d.]*px/)
  await expect(later.locator('[data-open-tasks] > .task-item').first()).toHaveAttribute('style', /translate: 0px;/)
  await page.mouse.up()

  await expect(later.locator('[data-open-tasks] > .task-item')).toHaveCount(3)
  await expect
    .poll(async () => {
      const labels = await later
        .locator('[data-open-tasks] > .task-item [role="checkbox"]')
        .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')))
      return labels.map((label) => /“(.+)”/.exec(label ?? '')?.[1])
    })
    .toEqual(['Top later', 'Plan the trip', 'First later'])
  await expect(later.locator('.task-landed')).toHaveCount(1)
  await expect(tasks.getByRole('checkbox')).toHaveCount(0)
  await expect(page.locator('.board')).not.toHaveClass(/board-dragging/)
})

test('supports the task shortcuts on the board', async ({ page }) => {
  await chooseView(page, 'Board')
  await page.goto('/')
  const tasks = column(page, 'Tasks')
  await expect(tasks).toBeVisible()

  await page.locator('body').press('n')
  const field = tasks.getByRole('textbox', { name: 'Add a task to Tasks' })
  await expect(field).toBeFocused()
  await field.fill('Shortcut task')
  await field.press('Enter')
  await field.press('Escape')

  await tasks.getByRole('button', { name: 'Open details for “Shortcut task”' }).focus()
  await page.keyboard.press('x')
  await expect(tasks.getByRole('checkbox', { name: /“Shortcut task”/ })).toHaveAttribute('aria-checked', 'true')

  await page.locator('body').press('r')
  await expect(page.locator('[data-board-column]').first().getByRole('textbox', { name: 'Rename list' })).toBeFocused()
})

test('cycles through the view combinations with the v key and remembers it', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Lists' })).toBeVisible()
  await page.locator('body').press('v')
  await expect(column(page, 'Tasks')).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: /Notifications/ })
      .getByText('Board on larger screens, Focus on phones', { exact: true }),
  ).toBeVisible()
  await page.reload()
  await expect(column(page, 'Tasks')).toBeVisible()
  await page.goto('/settings')
  await expect(page.getByRole('radio', { name: 'Board on larger screens, Focus on phones' })).toBeChecked()
})

test('offers six view combinations with a thumbnail each', async ({ page }) => {
  await page.goto('/settings')
  const group = page.getByRole('radiogroup', { name: 'View' })
  await expect(group.getByRole('radio')).toHaveCount(6)
  await expect(group.getByRole('radio', { name: 'Lists on larger screens, Lists on phones' })).toBeChecked()
  await expect(group.locator('.view-thumb')).toHaveCount(6)

  await group.getByRole('radio', { name: 'Lists on larger screens, Focus on phones' }).check({ force: true })
  await page.reload()
  await expect(group.getByRole('radio', { name: 'Lists on larger screens, Focus on phones' })).toBeChecked()
  await expect(page.getByText('Your settings are saved on this device.', { exact: false })).toBeVisible()
})

test('uses blue for phones when the accent is green', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Emerald' }).click()
  const tint = await page
    .locator('.view-option')
    .first()
    .evaluate((el) => getComputedStyle(el).getPropertyValue('--phone-tint').trim())
  expect(tint).toBe('#3b82f6')
})
