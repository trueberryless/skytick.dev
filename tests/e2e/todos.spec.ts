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

  await expect(page.getByRole('button', { name: /Clear \d+ completed/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Clear 1 completed' }).click()
  await expect(page.getByRole('button', { name: 'Clear 0 completed' })).toBeDisabled()
  await page.getByRole('link', { name: 'Back' }).click()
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

test('manages lists from the settings', async ({ page }) => {
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New list' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('button', { name: /Delete list/ })).toHaveCount(0)

  await page.getByRole('textbox', { name: 'List name' }).fill('Work')
  await page.getByRole('button', { name: 'New list' }).click()
  await expect(page.getByRole('list', { name: 'Lists' }).getByText('Work', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Rename list: Work' }).click()
  const rename = page.getByRole('textbox', { name: 'Rename list' })
  await rename.fill('Office')
  await rename.press('Enter')
  await expect(page.getByRole('list', { name: 'Lists' }).getByText('Office', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page.getByRole('tablist')).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Office' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: /Tasks/ })).toBeVisible()

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Delete list: Office' }).click()
  await page
    .getByRole('dialog', { name: 'Delete list: Office' })
    .getByRole('button', { name: 'Delete list', exact: true })
    .click()
  await expect(page.getByRole('list', { name: 'Lists' }).getByText('Office', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Delete list/ })).toHaveCount(0)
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
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Hide completed' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page.getByRole('checkbox', { name: /“Keep”/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“Finished”/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Hide completed' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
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

test('aligns the checkbox, text and add field on one grid', async ({ page }) => {
  await addTask(page, 'Aligned')
  const icon = await page.locator('form [aria-hidden="true"]').first().boundingBox()
  const tick = await page.locator('.tick-box').first().boundingBox()
  const field = await page.getByRole('textbox', { name: 'Add a task…' }).boundingBox()
  const label = await page.getByText('Aligned', { exact: true }).boundingBox()
  expect(tick!.x).toBeCloseTo(icon!.x, 0)
  expect(tick!.width).toBeCloseTo(icon!.width, 0)
  expect(label!.x).toBeCloseTo(field!.x, 0)
})

test('undoes and redoes with the keyboard and the buttons', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await addTask(page, 'Revert me')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  const box = page.getByRole('checkbox', { name: /“Revert me”/ })

  await box.click()
  await expect(box).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(box).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(box).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(box).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(box).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(box).toBeVisible()
})

test('undo only reverts what was changed on the current page', async ({ page }) => {
  await addTask(page, 'Home change')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('link', { name: 'Back' }).click()
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByRole('checkbox', { name: /“Home change”/ })).toHaveCount(0)
  await expect(page.locator('html')).toHaveClass(/dark/)

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
})

test('brings back a completed task that is hidden', async ({ page }) => {
  await addTask(page, 'Gone')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Hide completed' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  await page.getByRole('checkbox', { name: /“Gone”/ }).click()
  await expect(page.getByRole('checkbox', { name: /“Gone”/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('checkbox', { name: /“Gone”/ })).toHaveAttribute('aria-checked', 'false')
})

test('lines up the recurring tasks pill and the history buttons', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Add a task…' }).fill('Water plants')
  await page.getByRole('button', { name: 'Repeat' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Add task' }).click()
  await addTask(page, 'Something')
  const pill = await page.getByRole('button', { name: '1 recurring task' }).boundingBox()
  const history = await page.getByRole('group', { name: 'History' }).boundingBox()
  expect(history!.y).toBeCloseTo(pill!.y, 0)
  expect(history!.height).toBeCloseTo(pill!.height, 0)
})

test('reorders tasks by dragging and by keyboard, with undo and redo', async ({ page }) => {
  await addTask(page, 'First')
  await addTask(page, 'Second')
  await addTask(page, 'Third')
  const names = () => page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')))
  const order = ['“Third”', '“Second”', '“First”']
  await expect.poll(names).toEqual(order.map((n) => expect.stringContaining(n)))

  const handle = page.getByRole('button', { name: 'Reorder Third' })
  await page.getByText('Third', { exact: true }).hover()
  const from = (await handle.boundingBox())!
  const target = (await page.getByRole('button', { name: 'Reorder First' }).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + 20, { steps: 5 })
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 + 10, { steps: 10 })
  await page.mouse.up()
  await expect.poll(names).toEqual(['“Second”', '“First”', '“Third”'].map((n) => expect.stringContaining(n)))

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(names).toEqual(order.map((n) => expect.stringContaining(n)))
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(names).toEqual(['“Second”', '“First”', '“Third”'].map((n) => expect.stringContaining(n)))

  await page.getByRole('button', { name: 'Reorder Third' }).focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(names).toEqual(['“Second”', '“Third”', '“First”'].map((n) => expect.stringContaining(n)))
  await expect(page.getByRole('status').filter({ hasText: 'Moved Third to position 2 of 3' })).toBeAttached()

  await page.reload()
  await expect.poll(names).toEqual(['“Second”', '“Third”', '“First”'].map((n) => expect.stringContaining(n)))
})

test('the dragged task follows the cursor when dragged upwards', async ({ page }) => {
  await addTask(page, 'First')
  await addTask(page, 'Second')
  await addTask(page, 'Third')
  const handle = page.getByRole('button', { name: 'Reorder First' })
  await page.getByText('First', { exact: true }).hover()
  const start = (await handle.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 50, { steps: 5 })
  await expect.poll(async () => (await handle.boundingBox())!.y).toBeCloseTo(start.y - 50, 0)
  await page.mouse.move(x, y - 100, { steps: 5 })
  await expect.poll(async () => (await handle.boundingBox())!.y).toBeCloseTo(start.y - 84, -1)
  await page.mouse.up()

  await expect
    .poll(async () => (await page.getByRole('checkbox').first().getAttribute('aria-label')) ?? '')
    .toContain('“First”')
})

test('drops a task into last place when dragged far below the list', async ({ page }) => {
  await addTask(page, 'First')
  await addTask(page, 'Second')
  await addTask(page, 'Third')
  const handle = page.getByRole('button', { name: 'Reorder Third' })
  await page.getByText('Third', { exact: true }).hover()
  const start = (await handle.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 300, { steps: 10 })
  await page.mouse.up()
  await expect
    .poll(async () => (await page.getByRole('checkbox').last().getAttribute('aria-label')) ?? '')
    .toContain('“Third”')
})

test('a dropped task never jumps back to its old place while it saves', async ({ page }) => {
  await addTask(page, 'First')
  await addTask(page, 'Second')
  await addTask(page, 'Third')
  const handle = page.getByRole('button', { name: 'Reorder Third' })
  await page.getByText('Third', { exact: true }).hover()
  const start = (await handle.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 300, { steps: 10 })
  await page.evaluate(() => {
    const samples: number[] = []
    ;(window as unknown as { samples: number[] }).samples = samples
    const text = [...document.querySelectorAll('.todo-text')].find((el) => el.textContent === 'Third')!
    const sample = () => {
      samples.push(text.getBoundingClientRect().top)
      requestAnimationFrame(sample)
    }
    sample()
  })
  await page.mouse.up()
  await expect
    .poll(async () => (await page.getByRole('checkbox').last().getAttribute('aria-label')) ?? '')
    .toContain('“Third”')
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)))

  const samples = await page.evaluate(() => (window as unknown as { samples: number[] }).samples)
  const steps = samples.slice(1).map((value, index) => value - samples[index]!)
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(-0.5)
})
