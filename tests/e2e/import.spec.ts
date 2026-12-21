import { expect, test } from './fixtures'

test('imports a pasted checklist from the settings', async ({ page }) => {
  await page.goto('/settings?tab=data')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import tasks' })
  await dialog
    .getByRole('textbox', { name: 'Or paste a list' })
    .fill('# Trip\n- [ ] Passport\n- [x] Book hotel\n- [ ] Tickets')
  await dialog.getByRole('button', { name: 'Continue' }).click()

  await expect(dialog.getByRole('checkbox', { name: /Trip/ })).toBeChecked()
  await expect(dialog.getByText('3 tasks · Plain text')).toBeVisible()
  const includeDone = dialog.getByRole('switch', { name: 'Include completed tasks' })
  await expect(includeDone).not.toBeChecked()
  await includeDone.click()
  await expect(dialog.getByRole('button', { name: 'Import 3 tasks' })).toBeVisible()
  await includeDone.click()
  await dialog.getByRole('button', { name: 'Import 2 tasks' }).click()

  await expect(page.getByText('Import finished', { exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Trip', level: 1 })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“Passport”/ })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /“Book hotel”/ })).toHaveCount(0)
})

test('imports a file and tells which files it could not read', async ({ page }) => {
  await page.goto('/settings?tab=data')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import tasks' })
  await dialog.getByLabel(/Choose files/).setInputFiles([
    { name: 'Errands.csv', mimeType: 'text/csv', buffer: Buffer.from('Title,Notes\nPost office,Parcel\n') },
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) },
  ])
  await expect(dialog.getByRole('list', { name: 'Chosen files' }).getByRole('listitem')).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Remove photo.png' }).click()
  await dialog
    .getByLabel(/Choose files/)
    .setInputFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from([1, 2, 3]) }])
  await dialog.getByRole('button', { name: 'Continue' }).click()

  await expect(dialog.getByText('Could not read photo.png.')).toBeVisible()
  await expect(dialog.getByText('1 task · CSV')).toBeVisible()
  await dialog.getByRole('button', { name: 'Import 1 task' }).click()
  await expect(page.getByText('Import finished', { exact: true })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Errands', level: 1 })).toBeVisible()
})

test('explains where each app keeps its export', async ({ page }) => {
  await page.goto('/settings?tab=data')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import tasks' })
  await dialog.getByText('Where do I find my export?').click()
  for (const app of [
    'Todoist',
    'Microsoft To Do',
    'Google Tasks',
    'Apple Reminders',
    'TickTick',
    'Things',
    'Any.do',
    'Google Keep',
    'Remember The Milk',
    'OmniFocus',
  ]) {
    await expect(dialog.getByText(app, { exact: true })).toBeVisible()
  }
})
