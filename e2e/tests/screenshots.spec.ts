// Captures README screenshots from the real running app: `npm run screenshots`.
// Not part of `npm run verify`, so normal test runs never rewrite files in docs/.
import { expect, test } from '@playwright/test'
import { openAs, requestReturnViaApi, resetDemo, shownRooms, startCoverViaApi } from './helpers'

const out = (name: string) => `../docs/screenshots/${name}.png`
const phone = { width: 390, height: 844 }

test('capture README screenshots', async ({ browser, request }) => {
  await resetDemo(request)

  const visitor = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const welcome = await visitor.newPage()
  await welcome.goto('/')
  await expect(welcome.getByTestId('sign-in-ben')).toBeVisible()
  await welcome.screenshot({ path: out('01-welcome-desktop'), fullPage: true })
  await visitor.close()

  const coverId = await startCoverViaApi(request)
  const asha = await openAs(browser, 'asha')
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])
  await asha.page.getByTestId('prepare-handover').click()
  await expect(asha.page.getByTestId('give-back-16')).toBeVisible()
  await asha.page.screenshot({ path: out('02-asha-covering-preview-desktop'), fullPage: true })

  await asha.page.getByTestId('lang-te').click()
  await asha.page.setViewportSize(phone)
  await expect(asha.page.getByText('తిరిగి ఇవ్వండి')).toBeVisible()
  await asha.page.getByTestId('handover-preview').scrollIntoViewIfNeeded()
  await asha.page.screenshot({ path: out('06-asha-preview-telugu-phone') })
  await asha.page.getByTestId('lang-en').click()

  await requestReturnViaApi(request, coverId)
  const ben = await openAs(browser, 'ben', { viewport: phone })
  await expect(ben.page.getByTestId('confirm-return')).toBeVisible()
  await ben.page.getByTestId('confirm-return-panel').scrollIntoViewIfNeeded()
  await ben.page.screenshot({ path: out('03-ben-confirm-phone') })

  const dana = await openAs(browser, 'dana')
  await dana.page.getByTestId('assign-asha-16').click()
  await dana.page.getByTestId('save-asha').click()
  await expect(dana.page.getByTestId('history-list')).toContainText("changed Asha's regular rooms")

  await ben.page.getByTestId('confirm-return').click()
  await expect(ben.page.getByTestId('confirm-error')).toBeVisible()
  await ben.page.getByTestId('confirm-error').scrollIntoViewIfNeeded()
  await ben.page.screenshot({ path: out('04-ben-stale-preview-phone') })

  await ben.page.getByTestId('confirm-return').click()
  await expect(ben.page.getByTestId('break-message')).toBeVisible()
  await expect(dana.page.getByTestId('history-list')).toContainText('confirmed the return')
  await dana.page.screenshot({ path: out('05-lead-history-desktop'), fullPage: true })

  await Promise.all([asha.context.close(), ben.context.close(), dana.context.close()])
})
