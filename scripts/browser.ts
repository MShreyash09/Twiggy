import { chromium, expect } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { start } from './harness.ts'

// Pin the mealtime so screenshots and the order simulator stay reproducible.
const started = Date.now()
const server = await start({ now: () => Date.UTC(2026, 11, 25, 7) + Date.now() - started })
try {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? 'chrome',
    headless: true,
  })
  try {
    mkdirSync('test-results', { recursive: true })
    const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
    page.setDefaultTimeout(8000)
    await page.clock.setFixedTime(new Date(Date.UTC(2026, 11, 25, 7)))
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(server.url)
    await page.getByText('Genie · Local').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/home.png' })
    await page.getByRole('button', { name: /South Indian/ }).click()
    await page.getByRole('button', { name: 'Yes, proceed' }).waitFor()
    await page.locator('.trace summary').click()
    await expect(page.locator('.trace')).toContainText('preview_order')
    await page.screenshot({ path: 'test-results/chat.png' })
    await page.getByRole('button', { name: 'Yes, proceed' }).click()
    await expect(page.locator('.tracking')).toContainText('placed')
    await page.getByRole('button', { name: 'Cancel order' }).click()
    await expect(page.locator('.answer').last()).toContainText('to cancel')
    await page.getByLabel('Ask Genie').fill('yes')
    await page.getByLabel('Ask Genie').press('Enter')
    await expect(page.locator('.tracking')).toContainText('cancelled')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Clear chat' }).click()
    await page.evaluate(() => sessionStorage.clear())
    await page.reload()
    await page.locator('.for-me:enabled').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/mobile.png' })
    await page.getByRole('button', { name: 'Open cart' }).click()
    await page.getByRole('button', { name: /My preferences/ }).click()
    await page.getByRole('button', { name: 'peanut' }).click()
    await page.getByLabel('What should Genie call you?').fill('Asha')
    await page.getByLabel('Favourite cuisine').selectOption('South Indian')
    await page.getByLabel('Preferred spice').selectOption('2')
    await page.getByRole('button', { name: 'Save preferences' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await expect(page.locator('body')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    await expect(page.getByText(/Hi Asha!/)).toBeVisible()
    await page.getByRole('button', { name: /My lunch picks/ }).click()
    await page.getByRole('button', { name: /Preview option 1/ }).waitFor()
    await page.screenshot({ path: 'test-results/mobile-picks.png' })
    await page.setViewportSize({ width: 1366, height: 840 })
    await page.reload()
    await expect(page.getByText(/Hi Asha!/)).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/personal.png' })
    await page.getByRole('button', { name: /My lunch picks/ }).click()
    await page.getByRole('button', { name: /Preview option 1/ }).waitFor()
    await page.screenshot({ path: 'test-results/picks.png' })
    await page.getByRole('button', { name: /Preview option 1/ }).click()
    await page.getByRole('button', { name: 'Yes, proceed' }).waitFor()
    await expect(page.locator('.item')).toHaveCount(1)
    await page.getByRole('button', { name: 'No thanks' }).click()
    await expect(page.locator('.answer').last()).toContainText('left everything')
    expect(errors).toEqual([])
    console.log('Browser tests passed. Screenshots saved to test-results/.')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
