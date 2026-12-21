import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { centerX, expectOnLine, headerLines, STEP, textX } from './lines'

const SIZES = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 2560, height: 1440 },
]

async function chooseView(page: Page, view: string) {
  await page.goto('/settings?tab=appearance')
  const option = page.getByRole('radio', { name: view, exact: true })
  await option.check({ force: true })
  await expect(option).toBeChecked()
}

async function addTask(page: Page, text: string) {
  const field = page.getByRole('textbox', { name: 'Add a task…' }).first()
  await field.fill(text)
  await field.press('Enter')
  await expect(page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })).toBeVisible()
}

async function addSubtask(page: Page, parent: string, text: string) {
  await page.getByRole('button', { name: `Open details for “${parent}”` }).click()
  const panel = page.getByRole('dialog', { name: 'Task details' })
  const field = panel.getByRole('textbox', { name: 'Add a subtask' })
  await field.fill(text)
  await field.press('Enter')
  await expect(panel.getByText(text)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
}

async function seed(page: Page) {
  await chooseView(page, 'Focus')
  await page.goto('/')
  await addTask(page, 'Call the bank')
  await addTask(page, 'Plan the trip')
  await addSubtask(page, 'Plan the trip', 'Book flights')
}

function taskText(scope: Page | Locator, name: string) {
  return scope.getByRole('button', { name: `Open details for “${name}”` })
}

async function expectTaskColumn(page: Page, scope: Page | Locator, list: string, heading: 'h1' | 'h2') {
  const { center, text } = await headerLines(page)

  await expectOnLine(
    center,
    centerX(scope.getByRole('button', { name: `Change icon of ${list}` })),
    centerX(scope.locator('.composer-icon')),
    centerX(scope.getByRole('checkbox', { name: /“Plan the trip”/ })),
    centerX(scope.getByRole('checkbox', { name: /“Call the bank”/ })),
  )
  await expectOnLine(center + STEP, centerX(scope.getByRole('checkbox', { name: /“Book flights”/ })))
  await expectOnLine(
    text,
    textX(scope.locator(heading)),
    textX(scope.getByPlaceholder('Add a task…')),
    textX(taskText(scope, 'Plan the trip')),
    textX(taskText(scope, 'Call the bank')),
  )
  await expectOnLine(text + STEP, textX(taskText(scope, 'Book flights')))
}

async function expectTrailingIcons(page: Page) {
  const { end } = await headerLines(page)
  const main = page.locator('main')

  await expectOnLine(
    end,
    centerX(main.getByRole('button', { name: 'Options for Tasks' })),
    centerX(main.getByRole('button', { name: 'Star', exact: true })),
    centerX(main.getByRole('button', { name: 'Star “Call the bank”' })),
  )
  if (await page.locator('header').getByRole('link', { name: 'Settings' }).isVisible()) {
    await expectOnLine(
      await centerX(page.locator('header').getByRole('link', { name: 'Settings' })),
      centerX(main.getByRole('button', { name: 'Redo' })),
    )
  }
}

for (const size of SIZES) {
  test.describe(`at ${size.width}x${size.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size)
      await seed(page)
    })

    test('lines up the focus view with the header', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()

      await expectTaskColumn(page, page.locator('main'), 'Tasks', 'h1')
      await expectTrailingIcons(page)
    })

    test('lines up a task opened as a list with the header', async ({ page }) => {
      await page.goto('/')
      await page.locator('body').click({ position: { x: 5, y: 300 } })
      await page.keyboard.press('j')
      await expect(page.getByRole('checkbox', { name: /“Plan the trip”/ })).toBeFocused()
      await page.keyboard.press('o')
      const trail = page.getByRole('navigation', { name: 'Task path' })
      await expect(trail).toBeVisible()
      const { center, text } = await headerLines(page)

      await expectOnLine(
        center,
        centerX(trail.locator('.iconify').first()),
        centerX(page.getByRole('checkbox', { name: /“Book flights”/ })),
      )
      await expectOnLine(
        text,
        textX(trail),
        textX(page.getByRole('heading', { level: 1 })),
        textX(taskText(page, 'Book flights')),
      )
    })

    test('lines up the lists view with the header', async ({ page }) => {
      await chooseView(page, 'Lists')
      await page.goto('/')
      await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
      const { center, text } = await headerLines(page)
      const sidebar = page.getByRole('complementary', { name: 'Lists' })

      if (await sidebar.isVisible()) {
        const items = await sidebar.locator('.list-nav-item').all()
        await expectOnLine(center, ...items.map((item) => centerX(item)))
        await expectOnLine(text, ...items.map((item) => textX(item)))
        const active = sidebar.locator('.list-nav-item-active')
        const [item, icon, count] = await Promise.all([
          active.boundingBox(),
          active.locator('.list-nav-icon').boundingBox(),
          active.locator('.tabular-nums').boundingBox(),
        ])
        expect(icon!.x - item!.x).toBe(item!.x + item!.width - count!.x - count!.width)
      } else {
        await expectOnLine(center, centerX(page.locator('.list-chip').first()))
      }
      await expectTrailingIcons(page)
    })

    test('lines up a board that fits with the header', async ({ page }) => {
      await chooseView(page, 'Board')
      await page.goto('/')
      const column = page.locator('[data-board-column]').first()
      await expect(column.getByRole('heading', { name: 'Tasks', level: 2 })).toBeVisible()

      await expectTaskColumn(page, column, 'Tasks', 'h2')
      await expectOnLine(
        await centerX(column.getByRole('button', { name: 'Star “Call the bank”' })),
        centerX(column.getByRole('button', { name: 'Options for Tasks' })),
        centerX(column.getByRole('button', { name: 'Star', exact: true })),
      )
    })

    test('lines up the settings page with the header', async ({ page }) => {
      await page.goto('/settings')
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
      const { center, left, right, text } = await headerLines(page)
      const main = page.locator('main')
      const note = main.locator('p.brand-line')
      const tabs = (await main.getByRole('tablist', { name: 'Settings sections' }).boundingBox())!
      const panel = (await main.getByRole('tabpanel').boundingBox())!

      await expectOnLine(center, centerX(main.getByRole('link', { name: 'Back' })), centerX(note))
      await expectOnLine(text, textX(main.getByRole('heading', { level: 1 })), textX(note))
      await expectOnLine(left, Promise.resolve(tabs.x))
      await expectOnLine(panel.x, textX(main.getByRole('heading', { name: 'Language', level: 2 })))
      await expectOnLine(right, Promise.resolve(panel.x + panel.width))
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    })
  })
}

test('keeps the sync prompt below a wide board at the header width and on its lines', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await seed(page)
  await addTask(page, 'Water the plants')
  await addTask(page, 'Pay rent')
  for (const name of ['Work', 'Ideas', 'Reading']) {
    await page.getByRole('button', { name: 'Switch list' }).click()
    await page.getByRole('menuitem', { name: 'New list' }).click()
    const rename = page.getByRole('textbox', { name: 'Rename list' })
    await rename.fill(name)
    await rename.press('Enter')
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  }
  await chooseView(page, 'Board')
  await page.goto('/')
  const prompt = page.getByRole('complementary', { name: 'Sync your tasks' })
  await expect(prompt).toBeVisible()
  const { center, text } = await headerLines(page)
  const [box, frame] = await Promise.all([prompt.boundingBox(), page.locator('.board-frame').boundingBox()])

  expect(frame!.width).toBeGreaterThan(box!.width)
  await expectOnLine(center, centerX(prompt))
  await expectOnLine(text, textX(prompt))
  expect(box!.width).toBe(1120)
  expect(box!.x).toBe(1440 - box!.x - box!.width)
})
