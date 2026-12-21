import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function addTask(page: Page, text: string) {
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  await field.fill(text)
  await field.press('Enter')
  await expect(page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })).toBeVisible()
}

function details(page: Page) {
  return page.getByRole('dialog', { name: 'Task details' })
}

function taskPath(page: Page) {
  return page.getByRole('navigation', { name: 'Task path' })
}

function openedTask(page: Page, name: string) {
  return taskPath(page).getByRole('button', { name: `Open details for “${name}”` })
}

function taskNames(page: Page) {
  return page
    .getByRole('main')
    .getByRole('checkbox')
    .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')))
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Add a task…' })).toBeVisible()
  await expect(page.getByText('No tasks yet')).toBeVisible()
})

test('adds, checks off and clears tasks', async ({ page }) => {
  await addTask(page, 'Buy milk')
  await addTask(page, 'Call mom')

  await page.getByRole('checkbox', { name: /“Buy milk”/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Done: Buy milk' })).toBeAttached()
  const completed = page.getByRole('button', { name: 'Completed (1)' })
  await expect(completed).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('checkbox', { name: /“Buy milk”/ })).toBeHidden()
  await completed.click()
  await expect(page.getByRole('checkbox', { name: /“Buy milk”.*not done/ })).toBeVisible()

  await page.getByRole('button', { name: 'Options for Tasks' }).click()
  await page.getByRole('menuitem', { name: 'Clear 1 completed' }).click()
  await expect(page.getByRole('button', { name: /Completed/ })).toHaveCount(0)
  await expect(page.getByText('Call mom')).toBeVisible()
})

test('keeps tasks after a reload', async ({ page }) => {
  await addTask(page, 'Persistent')
  await page.reload()
  await expect(page.getByText('Persistent')).toBeVisible()
})

test('sets a repeat before typing the task', async ({ page }) => {
  await page.getByRole('button', { name: 'Repeat' }).click()
  await page.getByRole('radio', { name: 'Weekly' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /^Repeat: Every week/ })).toBeVisible()
  await addTask(page, 'Weekly review')
  await expect(page.getByRole('button', { name: 'Repeating (1)' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('checkbox', { name: /“Weekly review”/ })).toBeVisible()
  await page.getByRole('button', { name: 'Repeating (1)' }).click()
  await expect(page.getByRole('button', { name: 'Pause “Weekly review”' })).toBeVisible()
})

test('stops and restarts a repeat in the details panel', async ({ page }) => {
  await addTask(page, 'Water plants')
  await page.getByRole('button', { name: 'Open details for “Water plants”' }).click()
  const panel = details(page)
  await panel.getByRole('button', { name: 'Repeat', exact: true }).click()
  await page.getByRole('radio', { name: 'Weekly' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(panel.getByRole('button', { name: /^Repeat: Every week/ })).toBeVisible()

  await panel.getByRole('button', { name: /^Repeat: Every week/ }).click()
  await page.getByRole('button', { name: "Don't repeat" }).click()
  await expect(panel.getByRole('button', { name: 'Repeat', exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Open details for “Water plants”' }).click()
  await expect(details(page).getByRole('button', { name: 'Repeat', exact: true })).toBeVisible()

  await details(page).getByRole('button', { name: 'Repeat', exact: true }).click()
  await page.getByRole('radio', { name: 'Daily' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(details(page).getByRole('button', { name: /^Repeat: Every day/ })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Daily' })).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(details(page)).toBeHidden()
  await page.getByRole('button', { name: 'Repeating (1)' }).click()
  await expect(page.getByRole('button', { name: 'Pause “Water plants”' })).toBeVisible()
})

test('picks a date for a new task', async ({ page }) => {
  await page.getByRole('button', { name: 'Date', exact: true }).click()
  await page.getByRole('button', { name: 'Tomorrow' }).click()
  await addTask(page, 'Dentist')
  await expect(page.locator('[data-todo]').filter({ hasText: 'Dentist' }).getByText('Tomorrow')).toBeVisible()
})

test('edits a task in the details panel', async ({ page }) => {
  await addTask(page, 'Typo')
  await page.getByRole('button', { name: 'Open details for “Typo”' }).click()
  const panel = details(page)
  const title = panel.getByRole('textbox', { name: 'Task', exact: true })
  await title.fill('Fixed')
  await title.press('Enter')
  await panel.getByRole('textbox', { name: 'Notes' }).fill('Some notes')
  await panel.getByRole('textbox', { name: 'Add a subtask' }).fill('First step')
  await panel.getByRole('textbox', { name: 'Add a subtask' }).press('Enter')
  await panel.getByRole('textbox', { name: 'Link' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Fixed', { exact: true })).toBeVisible()
  await expect(page.getByText('Some notes')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“First step”/ })).toBeVisible()
})

test('deletes a task and brings it back from the toast', async ({ page }) => {
  await addTask(page, 'Oops')
  await page.getByRole('button', { name: 'Open details for “Oops”' }).click()
  await details(page).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('checkbox', { name: /“Oops”/ })).toHaveCount(0)
  await page
    .getByRole('region', { name: /Notifications/ })
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect(page.getByRole('checkbox', { name: /“Oops”/ })).toBeVisible()
})

test('stars tasks and shows them in the starred view', async ({ page }) => {
  await addTask(page, 'Normal')
  await addTask(page, 'Important')
  await expect(page.getByRole('button', { name: 'Star “Normal”' }).locator('.iconify')).toHaveClass(/lucide:star/)
  await page.getByRole('button', { name: 'Star “Important”' }).click()
  const starred = page.getByRole('button', { name: 'Unstar “Important”' })
  await expect(starred).toHaveAttribute('aria-pressed', 'true')
  await expect(starred.locator('.iconify')).toHaveClass(/skytick:star-filled/)
  const view = page.getByRole('navigation', { name: 'Lists' }).getByRole('button', { name: /Starred/ })
  await view.click()
  await expect(view.locator('.iconify')).toHaveClass(/skytick:star-filled/)
  await expect(page.getByRole('heading', { name: 'Starred', level: 1 })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“Important”/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“Normal”/ })).toHaveCount(0)
})

test('shows the subtasks of a starred task in the starred view', async ({ page }) => {
  await addTask(page, 'Assignment')
  await page.getByRole('button', { name: 'Open details for “Assignment”' }).click()
  const subtask = details(page).getByRole('textbox', { name: 'Add a subtask' })
  for (const text of ['Argument parsing', 'Signals']) {
    await subtask.fill(text)
    await subtask.press('Enter')
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Star “Assignment”' }).click()
  await page.getByRole('button', { name: 'Star “Signals”' }).click()
  await page
    .getByRole('navigation', { name: 'Lists' })
    .getByRole('button', { name: /Starred/ })
    .click()

  const parent = page.getByRole('listitem').filter({ has: page.getByRole('checkbox', { name: /“Assignment”/ }) })
  const children = parent.getByRole('list').getByRole('checkbox')
  await expect(children).toHaveCount(2)
  await expect(page.getByRole('checkbox', { name: /“Signals”/ })).toHaveCount(1)

  await page.getByRole('checkbox', { name: /“Assignment”/ }).click()
  await expect(children).toHaveCount(0)
  await page.getByRole('button', { name: 'Completed (1)' }).click()
  await expect(children).toHaveCount(2)
  await expect(children.nth(1)).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('checkbox', { name: 'Mark “Assignment” as not done' }).click()
  await expect(children.first()).toHaveAttribute('aria-checked', 'false')
  await expect(children).toHaveCount(2)
})

test('creates, renames, switches and deletes lists', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Lists' })
  await nav.getByRole('button', { name: 'New list' }).click()
  const name = nav.getByRole('textbox', { name: 'List name' })
  await name.fill('Work')
  await name.press('Enter')
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()
  await addTask(page, 'Report')

  await page.getByRole('button', { name: 'Options for Work' }).click()
  await page.getByRole('menuitem', { name: 'Rename list' }).click()
  const rename = page.getByRole('textbox', { name: 'Rename list' })
  await rename.fill('Office')
  await rename.press('Enter')
  await expect(page.getByRole('heading', { name: 'Office', level: 1 })).toBeVisible()

  await nav.getByRole('button', { name: /^Tasks/ }).click()
  await expect(page.getByRole('checkbox', { name: /“Report”/ })).toHaveCount(0)
  await nav.getByRole('button', { name: /^Office/ }).click()
  await expect(page.getByRole('checkbox', { name: /“Report”/ })).toBeVisible()

  await page.getByRole('button', { name: 'Options for Office' }).click()
  await page.getByRole('menuitem', { name: 'Delete list' }).click()
  await page.getByRole('dialog', { name: 'Delete “Office”?' }).getByRole('button', { name: 'Delete list' }).click()
  await expect(nav.getByRole('button', { name: /^Office/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
})

test('asks guests to sign in before sharing', async ({ page }) => {
  await page.getByRole('button', { name: /Private\. Share…/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Share “Tasks”' })
  await expect(dialog.getByText('Sign in to share lists with other people or publish them.')).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('introduces hints gradually', async ({ page }) => {
  await expect(page.getByText(/Tasks can repeat|Press \? to see/)).toHaveCount(0)
  await addTask(page, 'one')
  await addTask(page, 'two')
  await expect(page.getByText('Tasks can repeat.')).toBeVisible()
  await addTask(page, 'three')
  await expect(page.getByText('Press ? to see keyboard shortcuts.')).toBeVisible()
})

test('leaves the add field with Escape so ? opens the shortcuts and retires the hint', async ({ page }) => {
  await addTask(page, 'one')
  await addTask(page, 'two')
  await addTask(page, 'three')
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  await expect(field).toBeFocused()
  await expect(page.getByText('Press ? to see keyboard shortcuts.')).toBeVisible()
  await field.press('Escape')
  await expect(field).not.toBeFocused()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Press ? to see keyboard shortcuts.')).toHaveCount(0)
})

test('opens the shortcuts from the hint itself', async ({ page }) => {
  await addTask(page, 'one')
  await addTask(page, 'two')
  await addTask(page, 'three')
  await page.getByRole('button', { name: 'Press ? to see keyboard shortcuts.' }).click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('supports keyboard shortcuts', async ({ page }) => {
  await addTask(page, 'First')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('j')
  await expect(page.getByRole('checkbox', { name: /“First”/ })).toBeFocused()
  await page.keyboard.press('s')
  await expect(page.getByRole('button', { name: 'Unstar “First”' })).toBeVisible()
  await page.keyboard.press('e')
  await expect(details(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(details(page)).toHaveCount(0)
  await page.getByRole('checkbox', { name: /“First”/ }).focus()
  await page.keyboard.press('x')
  await expect(page.getByRole('button', { name: 'Completed (1)' })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'Your tasks, simply done.' })).toBeVisible()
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
  await expect(page.getByRole('button', { name: 'Completed (1)' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Hide completed' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page.getByRole('checkbox', { name: /“Keep”/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Completed/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Hide completed' }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page.getByRole('button', { name: 'Completed (1)' })).toBeVisible()
})

test('aligns the add field, checkboxes and texts on one grid', async ({ page }) => {
  await addTask(page, 'Aligned')
  const icon = (await page.locator('.composer-icon').boundingBox())!
  const tick = (await page.locator('.tick-box').first().boundingBox())!
  const field = (await page.getByRole('textbox', { name: 'Add a task…' }).boundingBox())!
  const label = (await page.getByText('Aligned', { exact: true }).boundingBox())!
  expect(tick.x).toBeCloseTo(icon.x, 0)
  expect(tick.width).toBeCloseTo(icon.width, 0)
  expect(label.x).toBeCloseTo(field.x, 0)
})

function centerOf(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function centerOfLocator(page: Page, selector: Parameters<Page['locator']>[0]) {
  return centerOf((await page.locator(selector).first().boundingBox())!)
}

test('lines up the header, field and row buttons in the same columns', async ({ page }) => {
  await addTask(page, 'Columns')
  const star = page.getByRole('button', { name: 'Star “Columns”' })
  await star.click()
  const starred = page.getByRole('button', { name: 'Unstar “Columns”' })
  await expect
    .poll(async () => {
      const rowStar = centerOf((await starred.boundingBox())!)
      const rowTick = await centerOfLocator(page, '.task-row .tick-box')
      return Math.round(rowStar.y - rowTick.y)
    })
    .toBe(0)
  const rowStar = centerOf((await starred.boundingBox())!)
  const pickers = await page
    .locator('.composer .picker-chip')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((b) => b.left + b.width / 2))
  const header = await Promise.all(
    ['Undo', 'Redo', 'Options for Tasks'].map(async (name) =>
      centerOf((await page.getByRole('button', { name }).boundingBox())!),
    ),
  )
  expect(header.map((c) => Math.round(c.x))).toEqual(pickers.map((x) => Math.round(x)))
  expect(rowStar.x).toBeCloseTo(pickers.at(-1)!, 0)
})

test('puts hints and section toggles on the checkbox and text columns', async ({ page }) => {
  await addTask(page, 'Finished')
  await page.getByRole('checkbox', { name: /“Finished”/ }).click()
  await addTask(page, 'Open')
  const tick = (await page.locator('.task-row .tick-box').first().boundingBox())!
  const text = (await page.getByText('Open', { exact: true }).boundingBox())!
  const hint = page.locator('.list-hint').first()
  const hintIcon = centerOf((await hint.locator('.iconify').boundingBox())!)
  const hintText = (await hint.getByText('Tasks can repeat.', { exact: false }).boundingBox())!
  const toggle = page.getByRole('button', { name: 'Completed (1)' })
  const chevron = centerOf((await toggle.locator('.iconify').boundingBox())!)
  const label = (await toggle.getByText('Completed (1)').boundingBox())!
  expect(hintIcon.x).toBeCloseTo(centerOf(tick).x, 0)
  expect(hintText.x).toBeCloseTo(text.x, 0)
  expect(chevron.x).toBeCloseTo(centerOf(tick).x, 0)
  expect(label.x).toBeCloseTo(text.x, 0)
})

test('lines up the subtask icon with the first subtask in the details', async ({ page }) => {
  await addTask(page, 'Parent')
  await page.getByRole('button', { name: 'Open details for “Parent”' }).click()
  const panel = details(page)
  const field = panel.getByRole('textbox', { name: 'Add a subtask' })
  await field.fill('First')
  await field.press('Enter')
  const list = panel.getByRole('list', { name: 'Subtasks' })
  await expect(list.getByRole('checkbox')).toHaveCount(1)
  const offsets = await list.evaluate((ul) => {
    const middle = (el: Element) => {
      const box = el.getBoundingClientRect()
      return box.top + box.height / 2
    }
    const input = ul.parentElement!.querySelector('input')!
    const fieldText = input.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(input).paddingInlineStart)
    return {
      icon: middle(ul.parentElement!.previousElementSibling!) - middle(ul.querySelector('[role="checkbox"]')!),
      text: fieldText - ul.querySelector('li button:not([role="checkbox"])')!.getBoundingClientRect().left,
    }
  })
  expect(offsets.icon).toBeCloseTo(0, 0)
  expect(offsets.text).toBeCloseTo(0, 0)
})

test('gives a list its own icon on the checkbox column', async ({ page }) => {
  await addTask(page, 'Homework')
  const trigger = page.getByRole('button', { name: 'Change icon of Tasks' })
  await trigger.click()
  const school = page.getByRole('button', { name: 'School' })
  await expect(page.getByRole('button', { name: 'Default icon' })).toHaveAttribute('aria-pressed', 'true')
  await school.click()
  await expect(school).toBeHidden()
  await expect(trigger.locator('.iconify')).toHaveClass(/graduation-cap/)
  const sidebar = page.getByRole('navigation', { name: 'Lists' }).getByRole('button', { name: /Tasks/ })
  await expect(sidebar.locator('.iconify')).toHaveClass(/graduation-cap/)
  const icon = centerOf((await trigger.locator('.iconify').boundingBox())!)
  const tick = await centerOfLocator(page, '.task-row .tick-box')
  const heading = (await page.getByRole('heading', { name: 'Tasks', level: 1 }).boundingBox())!
  const text = (await page.getByText('Homework', { exact: true }).boundingBox())!
  expect(icon.x).toBeCloseTo(tick.x, 0)
  expect(heading.x).toBeCloseTo(text.x, 0)

  await page.reload()
  await trigger.click()
  await expect(page.getByRole('button', { name: 'School' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Default icon' }).click()
  await expect(trigger.locator('.iconify')).toHaveClass(/lucide:lock(?!-)/)
})

test('keeps the history buttons in the list header', async ({ page }) => {
  await addTask(page, 'Something')
  const heading = (await page.getByRole('heading', { name: 'Tasks', level: 1 }).boundingBox())!
  const history = (await page.getByRole('group', { name: 'History' }).boundingBox())!
  expect(history.y + history.height / 2).toBeCloseTo(heading.y + heading.height / 2, -1)
})

test('undoes and redoes with the keyboard and the buttons', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await addTask(page, 'Revert me')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  const star = page.getByRole('button', { name: /star “Revert me”/i })

  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(star).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('checkbox', { name: /“Revert me”/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByRole('checkbox', { name: /“Revert me”/ })).toBeVisible()
})

test('undo only reverts what was changed on the current page', async ({ page }) => {
  await addTask(page, 'Home change')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  await page.getByRole('tab', { name: 'Appearance' }).click()
  await page.getByRole('radio', { name: 'Dark', exact: true }).check({ force: true })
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

test('reorders tasks by dragging and by keyboard, with undo and redo', async ({ page }) => {
  await addTask(page, 'First')
  await addTask(page, 'Second')
  await addTask(page, 'Third')
  const order = ['“Third”', '“Second”', '“First”']
  await expect.poll(() => taskNames(page)).toEqual(order.map((n) => expect.stringContaining(n)))

  const handle = page.getByRole('button', { name: 'Reorder Third' })
  await page.getByText('Third', { exact: true }).hover()
  const from = (await handle.boundingBox())!
  const target = (await page.getByRole('button', { name: 'Reorder First' }).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, from.y + 20, { steps: 5 })
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 + 24, { steps: 10 })
  await page.mouse.up()
  const moved = ['“Second”', '“First”', '“Third”']
  await expect.poll(() => taskNames(page)).toEqual(moved.map((n) => expect.stringContaining(n)))

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => taskNames(page)).toEqual(order.map((n) => expect.stringContaining(n)))
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(() => taskNames(page)).toEqual(moved.map((n) => expect.stringContaining(n)))

  await page.getByRole('button', { name: 'Reorder Third' }).focus()
  await page.keyboard.press('ArrowUp')
  const nudged = ['“Second”', '“Third”', '“First”']
  await expect.poll(() => taskNames(page)).toEqual(nudged.map((n) => expect.stringContaining(n)))
  await expect(page.getByRole('status').filter({ hasText: 'Moved Third to position 2 of 3' })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Reorder Third' })).toBeFocused()

  await page.reload()
  await expect.poll(() => taskNames(page)).toEqual(nudged.map((n) => expect.stringContaining(n)))
})

function subtaskNames(page: Page, parent: string) {
  return page.evaluate((name) => {
    const item = [...document.querySelectorAll('[data-open-tasks] > li')].find(
      (li) => li.querySelector('.todo-text')?.textContent === name,
    )
    return [...(item?.querySelectorAll('.task-sublist .todo-text') ?? [])].map((text) => text.textContent)
  }, parent)
}

async function dragBy(page: Page, task: string, dx: number, dy: number) {
  await expect(page.locator('.task-enter-active')).toHaveCount(0)
  await page.getByText(task, { exact: true }).hover()
  const box = (await page.getByRole('button', { name: `Reorder ${task}` }).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 4, y + dy / 4, { steps: 5 })
  await page.mouse.move(x + dx, y + dy, { steps: 12 })
  await page.mouse.up()
}

async function rowCenterOffset(page: Page, from: string, to: string) {
  await expect(page.locator('.task-enter-active')).toHaveCount(0)
  const start = (await page.getByRole('button', { name: `Open details for “${from}”` }).boundingBox())!
  const end = (await page.getByRole('button', { name: `Open details for “${to}”` }).boundingBox())!
  return end.y + end.height / 2 - (start.y + start.height / 2)
}

test('nests a task by dropping it onto another and drags it back out', async ({ page }) => {
  await addTask(page, 'Tickets')
  await addTask(page, 'Passport')
  await addTask(page, 'Trip')

  await dragBy(page, 'Tickets', 0, await rowCenterOffset(page, 'Tickets', 'Trip'))
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Tickets'])
  await expect(page.getByRole('status').filter({ hasText: 'Tickets is now a subtask of Trip.' })).toBeAttached()

  await dragBy(page, 'Passport', 0, await rowCenterOffset(page, 'Passport', 'Trip'))
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Tickets', 'Passport'])

  await page.getByRole('button', { name: 'Reorder Passport' }).focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Passport', 'Tickets'])
  await expect(page.getByRole('button', { name: 'Reorder Passport' })).toBeFocused()

  await dragBy(page, 'Tickets', -40, 0)
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Passport'])
  await expect
    .poll(() => taskNames(page))
    .toEqual([
      expect.stringContaining('“Trip”'),
      expect.stringContaining('“Passport”'),
      expect.stringContaining('“Tickets”'),
    ])
  await expect(page.getByRole('status').filter({ hasText: 'Tickets is now a main task.' })).toBeAttached()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Passport', 'Tickets'])
  await page.reload()
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Passport', 'Tickets'])
})

test('moves a task in and out of a main task from the details panel', async ({ page }) => {
  await addTask(page, 'Tickets')
  await addTask(page, 'Trip')
  await page.getByRole('button', { name: 'Open details for “Tickets”' }).click()
  const select = details(page).getByRole('combobox', { name: 'Main task' })
  await expect(select).toHaveValue('')
  await select.selectOption({ label: 'Subtask of “Trip”' })
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Tickets'])
  await expect(details(page).getByRole('button', { name: 'Back to main task' })).toBeVisible()

  await select.selectOption({ label: 'Not a subtask' })
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual([])
  await expect(page.getByRole('checkbox', { name: /“Tickets”/ })).toBeVisible()
})

test('nests a task with its subtasks and opens it as a list', async ({ page }) => {
  await addTask(page, 'Socks')
  await addTask(page, 'Bags')
  await addTask(page, 'Trip')
  await page.getByRole('button', { name: 'Open details for “Socks”' }).click()
  await details(page).getByRole('combobox', { name: 'Main task' }).selectOption({ label: 'Subtask of “Bags”' })
  await page.keyboard.press('Escape')
  await expect.poll(() => subtaskNames(page, 'Bags')).toEqual(['Socks'])

  await dragBy(page, 'Bags', 0, await rowCenterOffset(page, 'Bags', 'Trip'))
  await expect.poll(() => subtaskNames(page, 'Trip')).toEqual(['Bags'])
  const counter = page.getByRole('button', { name: 'Open Bags as a list, 0 of 1 subtasks done' })
  await expect(counter).toBeVisible()

  await expect(async () => {
    await counter.click()
    await expect(page).toHaveURL(/\?task=/, { timeout: 500 })
  }).toPass()
  await expect(openedTask(page, 'Bags')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Back to Trip' })).toBeVisible()
  await expect.poll(() => taskNames(page)).toEqual([expect.stringContaining('“Socks”')])

  await page.reload()
  await expect(openedTask(page, 'Bags')).toBeVisible()
  const field = page.getByRole('textbox', { name: 'Add a subtask to Bags' })
  await field.fill('Shirts')
  await field.press('Enter')
  await expect
    .poll(() => taskNames(page))
    .toEqual([expect.stringContaining('“Shirts”'), expect.stringContaining('“Socks”')])

  await page.goBack()
  await expect(page).not.toHaveURL(/\?task=/)
  await expect(page.getByRole('button', { name: 'Open Bags as a list, 0 of 2 subtasks done' })).toBeVisible()
})

test('lifts a task and its subtasks as one solid card while dragging', async ({ page }) => {
  await addTask(page, 'Socks')
  await addTask(page, 'Bags')
  await page.getByRole('button', { name: 'Open details for “Socks”' }).click()
  await details(page).getByRole('combobox', { name: 'Main task' }).selectOption({ label: 'Subtask of “Bags”' })
  await page.keyboard.press('Escape')
  await expect.poll(() => subtaskNames(page, 'Bags')).toEqual(['Socks'])
  await expect(page.locator('.task-enter-active')).toHaveCount(0)

  await page.getByText('Bags', { exact: true }).hover()
  const box = (await page.getByRole('button', { name: 'Reorder Bags' }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 30, { steps: 6 })

  const card = page.locator('.task-item-lifted > .task-item-inner')
  await expect(card).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const [cardBox, subtaskBox] = await Promise.all([
    card.boundingBox(),
    page.getByRole('button', { name: 'Open details for “Socks”' }).boundingBox(),
  ])
  expect(subtaskBox!.y + subtaskBox!.height).toBeLessThanOrEqual(cardBox!.y + cardBox!.height)
  await page.mouse.up()
})

test('walks up the task path with the back button and the keyboard', async ({ page }) => {
  await addTask(page, 'Shirts')
  await addTask(page, 'Bags')
  await addTask(page, 'Trip')
  for (const [task, parent] of [
    ['Bags', 'Trip'],
    ['Shirts', 'Trip › Bags'],
  ]) {
    await page.getByRole('button', { name: `Open details for “${task}”` }).click()
    await details(page)
      .getByRole('combobox', { name: 'Main task' })
      .selectOption({ label: `Subtask of “${parent}”` })
    await page.keyboard.press('Escape')
  }

  await page.getByRole('button', { name: 'Open details for “Bags”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  await expect(details(page)).toBeHidden()
  await expect(openedTask(page, 'Bags')).toBeFocused()

  await page.getByRole('button', { name: 'Back to Trip' }).click()
  await expect(openedTask(page, 'Trip')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open details for “Bags”' })).toBeFocused()

  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('u')
  await expect(openedTask(page, 'Trip')).toBeHidden()
  await expect(page).not.toHaveURL(/\?task=/)

  await page.getByRole('button', { name: 'Open details for “Bags”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  const home = page.getByRole('link', { name: 'All tasks in Tasks' })
  await expect(home).toHaveText('Tasks')
  await home.click()
  await expect(page).not.toHaveURL(/\?task=/)
  await expect(home).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
})

async function nestChain(page: Page, names: string[]) {
  for (const name of names.toReversed()) await addTask(page, name)
  for (let index = names.length - 1; index > 0; index--) {
    await page.getByRole('button', { name: `Open details for “${names[index]}”` }).click()
    const select = details(page).getByRole('combobox', { name: 'Main task' })
    await select.selectOption({ label: `Subtask of “${names[index - 1]}”` })
    await page.keyboard.press('Escape')
    await expect(details(page)).toBeHidden()
    await expect.poll(() => subtaskNames(page, names[index - 1]!)).toContain(names[index])
    await expect(page.getByRole('button', { name: `Open details for “${names[index]}”` })).toHaveCount(1)
  }
}

function centerX(box: { x: number; width: number } | null) {
  return box!.x + box!.width / 2
}

test('keeps the task path on the grid and inside a narrow board column', async ({ page }) => {
  const names = [
    'Starlight PDF View Mode for printing the whole documentation site',
    'Research how other docs sites print',
    'investigate changesets and how releases should work',
    'Read the Chromium print docs',
    'Try page breaks',
  ]
  await nestChain(page, names)
  await page.getByRole('button', { name: /^Open Research how other docs sites print as a list/ }).click()
  await page.getByRole('button', { name: /^Open Read the Chromium print docs as a list/ }).click()
  await page.getByRole('button', { name: 'Open details for “Try page breaks”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  const path = taskPath(page)
  await expect(openedTask(page, 'Try page breaks')).toBeVisible()
  await expect(path.getByRole('link', { name: names[0] })).toBeVisible()
  await expect(path.getByRole('link', { name: /^All tasks in/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Add a subtask to Try page breaks' }).fill('Margins')
  await page.keyboard.press('Enter')

  const back = (await path.getByRole('button', { name: /^Back to/ }).boundingBox())!
  expect(Math.min(back.width, back.height)).toBeGreaterThanOrEqual(32)
  const listIcon = centerX(await page.getByRole('button', { name: /^Change icon of/ }).boundingBox())
  const plus = centerX(await page.locator('.composer-icon').boundingBox())
  expect(Math.abs(centerX(back) - listIcon)).toBeLessThan(1)
  expect(Math.abs(centerX(back) - plus)).toBeLessThan(1)
  const [firstCrumb, rowText] = await Promise.all([
    path.locator('.task-trail-text').first().boundingBox(),
    page.getByText('Margins', { exact: true }).boundingBox(),
  ])
  expect(Math.abs(firstCrumb!.x - rowText!.x)).toBeLessThan(1)

  const more = path.getByRole('button', { name: 'More tasks in the path' })
  const moreBox = (await more.boundingBox())!
  const dotsBox = (await more.locator('.iconify, svg').first().boundingBox())!
  expect(Math.abs(dotsBox.y + dotsBox.height / 2 - (moreBox.y + moreBox.height / 2))).toBeLessThan(1)

  await page.evaluate(() => localStorage.setItem('skytick-view', 'board'))
  await page.reload()
  await expect(path).toBeVisible()
  const [columnBox, pathBox, currentBox] = await Promise.all([
    page.locator('[data-board-column]').first().boundingBox(),
    path.boundingBox(),
    openedTask(page, 'Try page breaks').boundingBox(),
  ])
  expect(pathBox!.x + pathBox!.width).toBeLessThanOrEqual(columnBox!.x + columnBox!.width + 0.5)
  expect(currentBox!.x + currentBox!.width).toBeLessThanOrEqual(pathBox!.x + pathBox!.width + 0.5)
  expect(currentBox!.width).toBeGreaterThanOrEqual(56)
  expect(await path.evaluate((nav) => nav.scrollWidth - nav.clientWidth)).toBe(0)
})

test('marks the list name as a link back home without needing hover', async ({ page }) => {
  await nestChain(page, ['Trip', 'Bags', 'Socks'])
  await page.getByRole('button', { name: /^Open Bags as a list/ }).click()
  await expect(openedTask(page, 'Bags')).toBeVisible()
  await page.getByRole('button', { name: 'Open details for “Socks”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  await expect(openedTask(page, 'Socks')).toBeFocused()
  const home = page.getByRole('link', { name: 'All tasks in Tasks' })
  await expect(home).toHaveCSS('text-decoration-line', 'underline')
  await home.focus()
  await page.keyboard.press('Enter')
  await expect(page).not.toHaveURL(/\?task=/)
  await expect(home).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open details for “Bags”' })).toBeFocused()
})

test('opens a link to a task even when another list is selected', async ({ page }) => {
  await nestChain(page, ['Trip', 'Bags'])
  await page.getByRole('button', { name: 'Open details for “Trip”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  await expect(openedTask(page, 'Trip')).toBeVisible()
  const link = page.url()

  const nav = page.getByRole('navigation', { name: 'Lists' })
  await nav.getByRole('button', { name: 'New list' }).click()
  const name = nav.getByRole('textbox', { name: 'List name' })
  await name.fill('Work')
  await name.press('Enter')
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()
  await expect(page).not.toHaveURL(/\?task=/)

  await page.goto(link)
  await expect(openedTask(page, 'Trip')).toBeVisible()
  await expect(page).toHaveURL(/\?task=/)
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
})

test('keeps a long main task inside the details panel', async ({ page }) => {
  await nestChain(page, ['Starlight PDF View Mode for printing the whole documentation site', 'Research'])
  await page.getByRole('button', { name: 'Open details for “Research”' }).click()
  const panel = (await details(page).boundingBox())!
  const select = (await details(page).getByRole('combobox', { name: 'Main task' }).boundingBox())!
  expect(select.x + select.width).toBeLessThanOrEqual(panel.x + panel.width)
})

test('opens a task as a list without any motion when reduced motion is on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await addTask(page, 'Socks')
  await addTask(page, 'Bags')
  await page.getByRole('button', { name: 'Open details for “Socks”' }).click()
  await details(page).getByRole('combobox', { name: 'Main task' }).selectOption({ label: 'Subtask of “Bags”' })
  await page.keyboard.press('Escape')

  const row = page.locator('.task-row').first()
  const durations = await row.evaluate((el) => getComputedStyle(el).transitionDuration.split(',').map(parseFloat))
  expect(Math.max(...durations)).toBeLessThan(0.01)

  await page.evaluate(() => {
    const seen: string[] = []
    new MutationObserver(() => {
      if (document.documentElement.dataset.transition) seen.push(document.documentElement.dataset.transition)
    }).observe(document.documentElement, { attributes: true })
    ;(window as unknown as { seenTransitions: string[] }).seenTransitions = seen
  })
  await page.getByRole('button', { name: 'Open details for “Bags”' }).click()
  await details(page).getByRole('button', { name: 'Open as list' }).click()
  await expect(openedTask(page, 'Bags')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { seenTransitions: string[] }).seenTransitions)).toEqual([])
})

test('keeps the whole drag handle clear of the checkbox next to it', async ({ page }) => {
  await addTask(page, 'Grab me')
  await page.getByText('Grab me', { exact: true }).hover()
  const handle = page.getByRole('button', { name: 'Reorder Grab me' })
  const box = (await handle.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(24)
  expect(box.height).toBeGreaterThanOrEqual(24)
  const hits = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-drag-handle]') !== null,
    { x: box.x + box.width - 1, y: box.y + box.height / 2 },
  )
  expect(hits).toBe(true)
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
  await expect.poll(async () => (await taskNames(page)).at(-1) ?? '').toContain('“Third”')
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
  await expect.poll(async () => (await taskNames(page)).at(-1) ?? '').toContain('“Third”')
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)))

  const samples = await page.evaluate(() => (window as unknown as { samples: number[] }).samples)
  const steps = samples.slice(1).map((value, index) => value - samples[index]!)
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(-0.5)
})

test('shows a friendly page for a public list that does not exist', async ({ page }) => {
  await page.goto('/p/did:plc:nobody/3abc')
  await expect(page.getByRole('heading', { name: "This list isn't public" })).toBeVisible()
})

test('asks for sign in when opening an invite link', async ({ page }) => {
  await page.goto('/join/did:plc:owner/3abc')
  await expect(page.getByRole('heading', { name: "You're invited to a shared list" })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in to open it' })).toHaveAttribute(
    'href',
    '/login?redirect=%2Fjoin%2Fdid%3Aplc%3Aowner%2F3abc',
  )
})
