import { expect, test } from './fixtures'

test('finds every setting in its tab and keeps the tab on reload', async ({ page }) => {
  await page.goto('/settings')
  const tabs = page.getByRole('tablist', { name: 'Settings sections' })
  await expect(tabs.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Language', level: 2 })).toBeVisible()

  await tabs.getByRole('tab', { name: 'Appearance' }).click()
  await expect(page).toHaveURL(/\/settings\?tab=appearance$/)
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Hue and intensity' })).toBeVisible()

  await page.keyboard.press('ArrowRight')
  await expect(tabs.getByRole('tab', { name: 'Your data' })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Danger zone', level: 2 })).toBeVisible()

  await page.reload()
  await expect(tabs.getByRole('tab', { name: 'Your data' })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect(page).not.toHaveURL(/\/settings/)
})

test('picks an accent color from the field and keeps it', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  const hex = page.getByRole('textbox', { name: 'Hex code' })
  await expect(hex).toHaveValue('#3b82f6')
  const accentBefore = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--accent'),
  )

  const field = page.locator('.accent-field')
  const box = (await field.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.2, { steps: 5 })
  await page.mouse.up()

  await expect(hex).not.toHaveValue('#3b82f6')
  const picked = await hex.inputValue()
  expect(picked).toMatch(/^#[0-9a-f]{6}$/)
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent')))
    .not.toBe(accentBefore)

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Hex code' })).toHaveValue(picked)
})

test('steers the accent with the keyboard, presets and a typed code', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  const slider = page.getByRole('slider', { name: 'Hue and intensity' })
  const hex = page.getByRole('textbox', { name: 'Hex code' })
  await slider.focus()
  const hue = Number(await slider.getAttribute('aria-valuenow'))
  await page.keyboard.press('Shift+ArrowRight')
  await expect(slider).toHaveAttribute('aria-valuenow', String((hue + 30) % 360))
  await expect(hex).not.toHaveValue('#3b82f6')

  await page.getByRole('button', { name: 'Rose' }).click()
  await expect(page.getByRole('button', { name: 'Rose' })).toHaveAttribute('aria-pressed', 'true')
  await expect(hex).toHaveValue('#f43f5e')

  await hex.fill('10B981')
  await hex.press('Enter')
  await expect(page.getByRole('button', { name: 'Emerald' })).toHaveAttribute('aria-pressed', 'true')
})

test('undoes an accent change from the settings', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  await page.getByRole('button', { name: 'Violet' }).click()
  await expect(page.getByRole('textbox', { name: 'Hex code' })).toHaveValue('#8b5cf6')
  await page.locator('body').click({ position: { x: 5, y: 300 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByRole('textbox', { name: 'Hex code' })).toHaveValue('#3b82f6')
})

test('keeps the color field in place in a right-to-left language', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'skytick-locale', value: 'ar', url: String(baseURL) }])
  await page.goto('/settings?tab=appearance')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  const box = (await page.locator('.accent-field').boundingBox())!
  const first = (await page.locator('.accent-dot').first().boundingBox())!
  expect(first.x - box.x).toBeLessThan(box.width / 2)
})

test('fits a phone in every tab', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  for (const tab of ['general', 'appearance', 'data']) {
    await page.goto(`/settings?tab=${tab}`)
    await expect(page.getByRole('tabpanel')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  }
})
