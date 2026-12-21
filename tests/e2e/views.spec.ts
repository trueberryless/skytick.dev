import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { centerX, expectOnLine, headerLines } from './lines'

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

async function chooseView(page: Page, view: string) {
  await page.goto('/settings?tab=appearance')
  const option = page.getByRole('radio', { name: view, exact: true })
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

test('switches to the next view with the v key and remembers it', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('complementary', { name: 'Lists' })).toBeVisible()
  await page.locator('body').press('v')
  await expect(column(page, 'Tasks')).toBeVisible()
  await expect(
    page.getByRole('region', { name: /Notifications/ }).getByText('Every list side by side', { exact: true }),
  ).toBeVisible()
  await page.reload()
  await expect(column(page, 'Tasks')).toBeVisible()
  await page.goto('/settings?tab=appearance')
  await expect(page.getByRole('radio', { name: 'Board', exact: true })).toBeChecked()
})

test('offers three views with a preview each', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  const group = page.getByRole('radiogroup', { name: 'View' })
  await expect(group.getByRole('radio')).toHaveCount(3)
  await expect(group.getByRole('radio', { name: 'Lists', exact: true })).toBeChecked()
  await expect(group.getByRole('radio', { name: 'Focus', exact: true })).toHaveAccessibleDescription(
    'One list at a time',
  )
  await expect(group.locator('.vp')).toHaveCount(3)
  await expect(group.locator('.vp-wide')).toHaveCount(3)

  await group.getByRole('radio', { name: 'Focus', exact: true }).check({ force: true })
  await page.reload()
  await expect(group.getByRole('radio', { name: 'Focus', exact: true })).toBeChecked()
  await expect(page.getByText('Your settings are saved on this device.', { exact: false })).toBeVisible()
})

async function boxOf(page: Page, selector: string) {
  return (await page.locator(selector).first().boundingBox())!
}

async function headerPlacement(page: Page) {
  const [logo, bar] = await Promise.all([boxOf(page, 'header a'), boxOf(page, 'header > div')])
  return { bar: [bar.x, bar.width], logo: logo.x }
}

async function columnWidths(page: Page) {
  return page
    .locator('[data-board-column]')
    .evaluateAll((columns) => columns.map((board) => board.getBoundingClientRect().width))
}

async function pageOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
}

for (const size of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1024, height: 768 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
]) {
  test(`keeps the header in place on every page and in every view at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await chooseView(page, 'Focus')
    await page.goto('/')
    await addList(page, 'Work')
    await addList(page, 'Life goals')
    await page.setViewportSize(size)

    const placements = []
    for (const view of ['Lists', 'Focus', 'Board']) {
      await chooseView(page, view)
      placements.push(await headerPlacement(page))
      await page.goto('/')
      await expect(
        page
          .locator('[data-board-column]')
          .or(page.getByRole('textbox', { name: 'Add a task…' }))
          .first(),
      ).toBeVisible()
      placements.push(await headerPlacement(page))
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0)
    }
    await page.goto('/privacy')
    placements.push(await headerPlacement(page))

    expect(new Set(placements.map((placement) => JSON.stringify(placement))).size).toBe(1)
  })
}

test('lets only a board whose lists do not fit grow past the header', async ({ page }) => {
  await chooseView(page, 'Focus')
  await page.goto('/')
  await addList(page, 'Work')
  await chooseView(page, 'Board')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/')
  await expect(page.locator('[data-board-column]')).toHaveCount(2)
  const { center } = await headerLines(page)
  await expectOnLine(center, centerX(page.getByRole('button', { name: 'Change icon of Tasks' })))
  expect(await columnWidths(page)).toEqual([384, 384])

  await chooseView(page, 'Focus')
  await page.goto('/')
  await addList(page, 'Life goals')
  await chooseView(page, 'Board')
  await page.goto('/')
  await expect(page.locator('[data-board-column]')).toHaveCount(3)
  expect((await headerLines(page)).center).toBe(center)
  const frame = await boxOf(page, '.board-frame')
  expect(frame.width).toBe(1424)
  expect(frame.x).toBe(1920 - frame.x - frame.width)
  expect(await columnWidths(page)).toEqual([384, 384, 384])
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0)

  await page.setViewportSize({ width: 1024, height: 768 })
  expect(await columnWidths(page)).toEqual([288, 288, 288])
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0)
  await expectOnLine(
    (await headerLines(page)).center,
    centerX(page.getByRole('button', { name: 'Change icon of Tasks' })),
  )
})

test('renders the board skeleton at the width of the loaded board', async ({ browser, page }) => {
  await chooseView(page, 'Focus')
  await page.goto('/')
  await addList(page, 'Work')
  await addList(page, 'Life goals')
  await chooseView(page, 'Board')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/')
  await expect(page.locator('[data-board-column]')).toHaveCount(3)
  const loaded = await boxOf(page, '.board-frame')

  const context = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
    viewport: { width: 1920, height: 1080 },
  })
  const server = await context.newPage()
  await server.route(
    (url) => !['127.0.0.1', 'localhost'].includes(url.hostname),
    (route) => route.abort(),
  )
  await server.goto(page.url())
  await expect(server.locator('.board-skeleton .board-column')).toHaveCount(3)
  expect(await boxOf(server, '.board-frame')).toMatchObject({ x: loaded.x, width: loaded.width, y: loaded.y })
  await context.close()
})
