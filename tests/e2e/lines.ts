import type { Locator, Page } from '@playwright/test'
import { expect } from './fixtures'

export interface HeaderLines {
  center: number
  end: number
  left: number
  right: number
  text: number
}

export const STEP = 32

export async function headerLines(page: Page): Promise<HeaderLines> {
  const brand = page.locator('header a[href="/"]')
  const logo = (await brand.locator('svg').first().boundingBox())!
  const theme = page.locator('header').getByRole('button', { name: /^Switch to/ })
  const button = (await theme.boundingBox())!

  return {
    center: logo.x + logo.width / 2,
    end: await centerX(theme),
    left: logo.x,
    right: button.x + button.width,
    text: await textX(brand),
  }
}

export function centerX(locator: Locator): Promise<number> {
  return locator.first().evaluate((element) => {
    const icon = element.matches('svg, .iconify') ? element : (element.querySelector('svg, .iconify') ?? element)
    const box = icon.getBoundingClientRect()
    return box.left + box.width / 2
  })
}

export function textX(locator: Locator): Promise<number> {
  return locator.first().evaluate((element) => {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const style = getComputedStyle(element)
      return (
        element.getBoundingClientRect().left +
        parseFloat(style.borderInlineStartWidth) +
        parseFloat(style.paddingInlineStart)
      )
    }
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? ''
      const start = text.search(/\S/)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + 1)
      const box = range.getBoundingClientRect()
      if (box.width) return box.left
    }
    throw new Error('The element has no visible text.')
  })
}

export async function expectOnLine(line: number, ...positions: Promise<number>[]) {
  for (const position of await Promise.all(positions)) expect(Math.abs(position - line)).toBeLessThan(0.5)
}
