import { expect, test } from './fixtures'

test('credits translators by name and links their Bluesky profile', async ({ page }) => {
  await page.goto('/translations')
  const credit = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: '@serhalp' }) })
  await expect(credit.getByText('Philippe Serhal', { exact: true })).toBeVisible()
  await expect(credit.getByRole('link', { name: 'Philippe Serhal on Bluesky' })).toHaveAttribute(
    'href',
    'https://bsky.app/profile/did:plc:5wdnwfs45bghuedlj3rdmani',
  )
})
