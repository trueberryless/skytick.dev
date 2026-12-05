import { expect, test } from './fixtures'

test('shows only the username when there is no display name opt-in', async ({ page }) => {
  await page.goto('/translations')
  const credit = page.getByRole('listitem').filter({ has: page.getByText('@serhalp', { exact: true }) })
  await expect(credit.getByText('Philippe Serhal', { exact: true })).toHaveCount(0)
  await expect(credit.getByRole('link', { name: 'serhalp on Bluesky' })).toHaveAttribute(
    'href',
    'https://bsky.app/profile/did:plc:5wdnwfs45bghuedlj3rdmani',
  )
})
