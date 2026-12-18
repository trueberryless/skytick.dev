import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { centerX, expectOnLine, headerLines, textX } from './lines'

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

test('links to the source code and the issue tracker from the settings on a phone', async ({ page }) => {
  await page.goto('/settings')
  const links = page.getByRole('navigation', { name: 'Legal' })
  await expect(links.getByRole('link', { name: 'Source code' })).toHaveAttribute(
    'href',
    'https://github.com/trueberryless/skytick',
  )
  await expect(links.getByRole('link', { name: 'Report an issue' })).toHaveAttribute(
    'href',
    'https://github.com/trueberryless/skytick/issues/new/choose',
  )
})

test('shows the board as swipeable columns on a phone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('skytick-view', 'board'))
  await page.goto('/')
  await page.getByRole('button', { name: 'New list' }).click()
  const name = page.getByRole('textbox', { name: 'List name' })
  await name.fill('Groceries')
  await name.press('Enter')
  await expect(page.locator('[data-board-column]')).toHaveCount(2)
  const first = (await page.locator('[data-board-column]').first().boundingBox())!
  const second = (await page.locator('[data-board-column]').nth(1).boundingBox())!
  const viewport = page.viewportSize()!
  expect(first.width).toBeGreaterThanOrEqual(280)
  expect(first.x + first.width).toBeLessThan(viewport.width)
  expect(second.x).toBeLessThan(viewport.width)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('hides the list chips in the focus view on a phone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('skytick-view', 'focus'))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Lists' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Switch list' }).click()
  await expect(page.getByRole('menuitemcheckbox', { name: 'Starred' })).toBeVisible()
})

test('keeps the Focus list name readable and Undo reachable on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addInitScript(() => localStorage.setItem('skytick-view', 'focus'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch list' }).click()
  await page.getByRole('menuitem', { name: 'New list' }).click()
  const name = page.getByRole('textbox', { name: 'Rename list' })
  await name.fill('Compras')
  await name.press('Enter')
  const heading = page.getByRole('heading', { name: 'Compras', level: 1 })
  await expect(heading).toBeVisible()
  expect(await heading.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const lineHeight = await heading.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
  expect((await heading.boundingBox())!.height).toBeLessThanOrEqual(lineHeight)

  await addTasks(page, ['Milk'])
  await page.getByRole('button', { name: 'Options for Compras' }).click()
  await page.getByRole('menuitem', { name: 'Undo' }).click()
  await expect(page.getByRole('checkbox', { name: /“Milk”/ })).toHaveCount(0)
})

async function addTasks(page: Page, texts: string[]) {
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  for (const text of texts) {
    await field.fill(text)
    await field.press('Enter')
    await expect(page.getByRole('checkbox', { name: new RegExp(`“${text}”`) })).toBeVisible()
  }
  await field.blur()
  await expect(page.locator('.task-enter-active')).toHaveCount(0)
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
  await expect(page.locator('.task-lifted')).toHaveCount(1)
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
  await expect(page.locator('.task-lifted')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /“Only”/ })).toHaveAttribute('aria-checked', 'false')
})

test('reorders from a thumb-sized handle on the right without hugging the screen edge', async ({ page }) => {
  await page.goto('/')
  await addTasks(page, ['First', 'Second'])
  const handle = (await page.getByRole('button', { name: 'Reorder Second' }).boundingBox())!
  const target = (await page.getByRole('button', { name: 'Reorder First' }).boundingBox())!
  expect(handle.x).toBeGreaterThan(page.viewportSize()!.width / 2)
  expect(page.viewportSize()!.width - handle.x - handle.width).toBeGreaterThanOrEqual(16)
  expect(handle.width).toBeGreaterThanOrEqual(44)
  expect(handle.height).toBeGreaterThanOrEqual(44)

  const cdp = await page.context().newCDPSession(page)
  const x = handle.x + handle.width / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: handle.y + 22 }] })
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x, y: target.y + target.height - 2 }],
  })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const topLevel = page.locator('[data-open-tasks] > .task-item > .task-item-inner > [data-todo]')
  await expect(topLevel).toHaveCount(2)
  await expect(topLevel.nth(0).getByRole('checkbox')).toHaveAccessibleName(/“First”/)
  await expect(topLevel.nth(1).getByRole('checkbox')).toHaveAccessibleName(/“Second”/)
})

test('stars a task from details without reserving a star button in the task row', async ({ page }) => {
  await page.goto('/')
  await addTasks(page, ['Milk'])
  const title = page.getByRole('button', { name: 'Open details for “Milk”' })
  const task = page.locator('[data-todo]').filter({ has: title })
  const width = (await title.boundingBox())!.width
  await expect(task.getByRole('button', { name: 'Star “Milk”' })).toBeHidden()
  await title.click()
  const details = page.getByRole('dialog', { name: 'Task details' })
  await details.getByRole('button', { name: 'Star “Milk”' }).click()
  await expect(details.getByRole('button', { name: 'Unstar “Milk”' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(task.locator('.task-star-mark')).toBeVisible()
  await expect(title).toHaveAccessibleDescription('Starred')
  expect((await title.boundingBox())!.width).toBe(width)
})

test('switches lists with the chips above the list', async ({ page }) => {
  await page.goto('/')
  const chips = page.getByRole('navigation', { name: 'Lists' })
  await chips.getByRole('button', { name: 'New list' }).click()
  const name = chips.getByRole('textbox', { name: 'List name' })
  await name.fill('Groceries')
  await name.press('Enter')
  await expect(page.getByRole('heading', { name: 'Groceries', level: 1 })).toBeVisible()
  await chips.getByRole('button', { name: 'Starred' }).click()
  await expect(page.getByRole('heading', { name: 'Starred', level: 1 })).toBeVisible()
})

test('opens task details as a bottom sheet', async ({ page }) => {
  await page.goto('/')
  await addTasks(page, ['Sheet'])
  await page.getByRole('button', { name: 'Open details for “Sheet”' }).click()
  const sheet = page.getByRole('dialog', { name: 'Task details' })
  await expect(sheet).toBeVisible()
  const viewport = page.viewportSize()!
  await expect
    .poll(async () => {
      const box = (await sheet.boundingBox())!
      return Math.round(box.y + box.height)
    })
    .toBe(viewport.height)
  expect((await sheet.boundingBox())!.width).toBe(viewport.width)
})

test('shows phone previews on a phone', async ({ page }) => {
  await page.goto('/settings')
  const group = page.getByRole('radiogroup', { name: 'View' })
  await expect(group.locator('.vp-compact')).toHaveCount(3)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('lines up the lists, tasks and drag handles with the header on a phone', async ({ page }) => {
  await page.goto('/')
  const field = page.getByRole('textbox', { name: 'Add a task…' })
  await field.fill('Water the plants')
  await field.press('Enter')
  const checkbox = page.getByRole('checkbox', { name: /“Water the plants”/ })
  await expect(checkbox).toBeVisible()
  const { center, end, text } = await headerLines(page)

  await expectOnLine(
    center,
    centerX(page.locator('.list-chip').first()),
    centerX(page.getByRole('button', { name: 'Change icon of Tasks' })),
    centerX(page.locator('.composer-icon')),
    centerX(checkbox),
  )
  await expectOnLine(
    text,
    textX(page.getByRole('heading', { name: 'Tasks', level: 1 })),
    textX(field),
    textX(page.getByRole('button', { name: 'Open details for “Water the plants”' })),
  )
  await expectOnLine(
    end,
    centerX(page.getByRole('button', { name: 'Options for Tasks' })),
    centerX(page.getByRole('button', { name: 'Star', exact: true })),
    centerX(page.getByRole('button', { name: 'Reorder Water the plants' }).locator('.iconify')),
  )
})
