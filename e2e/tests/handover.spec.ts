import { expect, test } from '@playwright/test'
import {
  Api,
  appErrors,
  expectRoomCheck,
  openAs,
  requestReturnViaApi,
  resetDemo,
  roomRow,
  shownRooms,
  startCoverViaApi,
} from './helpers'

test.beforeEach(async ({ request }) => {
  await resetDemo(request)
})

test('Ben and Asha complete the handover in two signed-in browsers without reloading', async ({ browser, request }) => {
  const ben = await openAs(browser, 'ben')
  const asha = await openAs(browser, 'asha')

  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14])
  await expectRoomCheck(asha.page, 16, false)
  await expectRoomCheck(asha.page, 14, true, 'Your regular room')

  // Ben asks Asha to cover both rooms.
  await ben.page.getByTestId('colleague-asha').click()
  await ben.page.getByTestId('send-request').click()
  await expect(ben.page.getByTestId('break-status')).toContainText('Waiting for Asha to answer your request for rooms 14 and 16.')

  // Asha sees it by polling, without a reload, and accepts.
  await expect(asha.page.getByTestId('incoming-ben')).toContainText('Ben asks you to cover rooms 14 and 16 during a break.')
  await asha.page.getByTestId('incoming-ben').getByRole('button', { name: 'Accept cover' }).click()

  // 12, 14 and 16, with 14 listed once and both reasons shown in words.
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])
  await expect(roomRow(asha.page, 14)).toHaveCount(1)
  await expect(roomRow(asha.page, 14)).toContainText('Your regular room')
  await expect(roomRow(asha.page, 14)).toContainText('Covering for Ben')
  await expect(roomRow(asha.page, 16)).toContainText('Covering for Ben')
  await expectRoomCheck(asha.page, 16, true, 'Covering for Ben')
  await expect(ben.page.getByTestId('break-status')).toContainText('Asha is covering rooms 14 and 16.')
  await expect(ben.page.getByTestId('rooms-away-note')).toContainText('While you are on a break, Asha also receives alerts for rooms 14 and 16.')

  // Asha checks the read-only preview: keep 12 and 14, give back only 16.
  await asha.page.getByTestId('prepare-handover').click()
  const preview = asha.page.getByTestId('handover-preview')
  await expect(preview.getByTestId('keep-12')).toContainText('your regular room')
  await expect(preview.getByTestId('keep-14')).toContainText('your regular room')
  await expect(preview.getByTestId('give-back-16')).toBeVisible()
  await expect(preview.getByTestId('keep-16')).toHaveCount(0)
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])
  await preview.getByTestId('request-return').click()
  await expect(asha.page.getByTestId('covering-status')).toContainText('waiting for Ben to confirm')

  // Cover is still active until Ben confirms, even across a refresh.
  await asha.page.reload()
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])

  // Ben sees the same preview from his side and confirms with a double tap.
  const panel = ben.page.getByTestId('confirm-return-panel')
  await expect(panel.getByTestId('give-back-16')).toBeVisible()
  await expect(panel.getByTestId('keep-14')).toContainText("Asha's regular room")
  await panel.getByTestId('confirm-return').dblclick()
  await expect(ben.page.getByTestId('break-message')).toContainText('You are back. Asha gave back room 16.')
  await expect(ben.page.getByTestId('rooms-away-note')).toHaveCount(0)

  // Asha's screen updates without a reload: 16 leaves, 12 and 14 stay.
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14])
  await expect(roomRow(asha.page, 14)).toContainText('Your regular room')
  await expect(roomRow(asha.page, 14)).not.toContainText('Covering for Ben')
  await expectRoomCheck(asha.page, 16, false)
  await expectRoomCheck(asha.page, 14, true, 'Your regular room')

  // Refreshing either screen keeps the result.
  await Promise.all([asha.page.reload(), ben.page.reload()])
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14])
  await expect.poll(() => shownRooms(ben.page)).toEqual([14, 16])

  // The double tap produced exactly one confirmation in the audit history.
  const dana = await Api.signIn(request, 'dana')
  const { entries } = await dana.get('/lead/audit')
  expect(entries.filter((entry: { event: string }) => entry.event === 'cover.return_confirmed')).toHaveLength(1)

  expect(appErrors(ben)).toEqual([])
  expect(appErrors(asha)).toEqual([])
  await Promise.all([ben.context.close(), asha.context.close()])
})

test('a lead reassignment after the preview forces a refreshed preview before the return is confirmed', async ({ browser, request }) => {
  const coverId = await startCoverViaApi(request)
  await requestReturnViaApi(request, coverId)

  const ben = await openAs(browser, 'ben')
  const asha = await openAs(browser, 'asha')
  const dana = await openAs(browser, 'dana')

  // Ben opens the confirmation: Asha would give back 16.
  const panel = ben.page.getByTestId('confirm-return-panel')
  await expect(panel.getByTestId('give-back-16')).toBeVisible()

  // Meanwhile the lead makes 16 one of Asha's regular rooms.
  await dana.page.getByTestId('assign-asha-16').click()
  await dana.page.getByTestId('save-asha').click()
  await expect(dana.page.getByTestId('assign-asha')).toContainText("Saved. Asha's regular rooms are now 12, 14, 16.")
  await expect(dana.page.getByTestId('history-list')).toContainText("Dana changed Asha's regular rooms from 12, 14 to 12, 14, 16.")

  // Ben's preview is now stale. Confirming is refused and the cover stays active.
  await panel.getByTestId('confirm-return').click()
  await expect(ben.page.getByTestId('confirm-error')).toContainText('The rooms changed after this preview was made.')
  await expect(panel.getByTestId('keep-16')).toContainText("Asha's regular room")
  await expect(panel.getByTestId('give-back-16')).toHaveCount(0)
  const benApi = await Api.signIn(request, 'ben')
  expect((await benApi.get(`/covers/${coverId}`)).cover.status).toBe('return_pending')
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])

  // Ben confirms the refreshed preview explicitly.
  await panel.getByTestId('confirm-return').click()
  await expect(ben.page.getByTestId('break-message')).toContainText('Asha keeps every room for another reason.')
  await expect.poll(async () => (await benApi.get(`/covers/${coverId}`)).cover.status).toBe('ended')
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14, 16])
  await expect(roomRow(asha.page, 16)).toContainText('Your regular room')
  await expect(roomRow(asha.page, 16)).not.toContainText('Covering for Ben')

  // Ben's first confirmation is refused with 409 Conflict on purpose; nothing else may fail.
  expect(appErrors(ben, [409])).toEqual([])
  for (const person of [asha, dana]) expect(appErrors(person)).toEqual([])
  await Promise.all([ben.context.close(), asha.context.close(), dana.context.close()])
})

test('offline and lost responses never report a return the server has not confirmed', async ({ browser, request }) => {
  const coverId = await startCoverViaApi(request)
  await requestReturnViaApi(request, coverId)
  const benApi = await Api.signIn(request, 'ben')
  const ashaApi = await Api.signIn(request, 'asha')

  const ben = await openAs(browser, 'ben')
  const panel = ben.page.getByTestId('confirm-return-panel')
  await expect(panel.getByTestId('confirm-return')).toBeVisible()

  // Offline: nothing is sent or queued, and the screen says so.
  await ben.context.setOffline(true)
  await expect(ben.page.getByTestId('offline-notice')).toBeVisible()
  await panel.getByTestId('confirm-return').click()
  await expect(ben.page.getByTestId('confirm-error')).toContainText('You are offline. Nothing was sent.')
  await ben.context.setOffline(false)
  await expect(ben.page.getByTestId('offline-notice')).toHaveCount(0)
  // Back online, the earlier tap was not sent silently.
  await ben.page.waitForTimeout(1500)
  expect((await benApi.get(`/covers/${coverId}`)).cover.status).toBe('return_pending')
  expect(await ashaApi.rooms()).toEqual([12, 14, 16])

  // Lost response: the server applies the confirmation but the reply never arrives.
  let dropped = 0
  await ben.page.route('**/confirm-return', async route => {
    await route.fetch() // reaches the real API
    dropped++
    await route.abort('connectionreset')
  })
  await panel.getByTestId('confirm-return').click()
  // The app re-reads the server before reporting success.
  await expect(ben.page.getByTestId('break-message')).toContainText('The connection dropped, so we checked with the server')
  expect(dropped).toBe(1)
  await ben.page.unroute('**/confirm-return')
  expect((await benApi.get(`/covers/${coverId}`)).cover.status).toBe('ended')
  expect(await ashaApi.rooms()).toEqual([12, 14])

  expect(appErrors(ben)).toEqual([])
  await ben.context.close()
})

test('a declined request grants no coverage', async ({ browser }) => {
  const ben = await openAs(browser, 'ben')
  const asha = await openAs(browser, 'asha')
  await ben.page.getByTestId('colleague-asha').click()
  await ben.page.getByTestId('send-request').click()
  await asha.page.getByTestId('incoming-ben').getByRole('button', { name: 'Decline' }).click()
  await expect(asha.page.getByTestId('incoming-message')).toContainText('You declined. No rooms were added.')
  await expect.poll(() => shownRooms(asha.page)).toEqual([12, 14])
  await expect(ben.page.getByTestId('break-declined')).toContainText('Asha declined your request')
  expect(appErrors(ben)).toEqual([])
  expect(appErrors(asha)).toEqual([])
  await Promise.all([ben.context.close(), asha.context.close()])
})

test('keyboard only: sign in, ask for cover and switch language', async ({ page }) => {
  await page.goto('/')
  const button = page.getByTestId('sign-in-ben')
  await expect(button).toBeVisible()
  // Tab through the page until the "Continue as Ben" button has focus.
  for (let i = 0; i < 20 && !(await button.evaluate(node => node === document.activeElement)); i++) {
    await page.keyboard.press('Tab')
  }
  await expect(button).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('signed-in-as')).toContainText('Signed in as Ben')

  await page.getByTestId('colleague-asha').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('colleague-asha')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('send-request').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('break-status')).toContainText('Waiting for Asha')

  await expect(page.getByTestId('lang-en')).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('lang-te').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('lang-te')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('lang-en')).toHaveAttribute('aria-checked', 'false')
  await expect(page.locator('html')).toHaveAttribute('lang', 'te')
  await expect(page.getByTestId('break-status')).toContainText('సమాధానం కోసం వేచి ఉంది')
  await expect(page.getByRole('heading', { name: 'మీకు హెచ్చరికలు వచ్చే గదులు' })).toBeVisible()
})

test('another unit sees none of North Unit and phone layout has no horizontal overflow', async ({ browser, request }) => {
  await startCoverViaApi(request)
  const eli = await openAs(browser, 'eli', { viewport: { width: 375, height: 812 } })
  await expect.poll(() => shownRooms(eli.page)).toEqual([12, 14])
  await expect(eli.page.getByTestId('covering-card')).toHaveCount(0)
  await expectRoomCheck(eli.page, 16, false)
  const overflow = await eli.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  expect(appErrors(eli)).toEqual([])
  await eli.context.close()

  const faye = await openAs(browser, 'faye', { viewport: { width: 375, height: 812 } })
  await expect(faye.page.getByText('Nothing has happened yet.')).toBeVisible()
  await expect(faye.page.getByText('No open cover requests.')).toBeVisible()
  await expect(faye.page.getByTestId('assign-asha')).toHaveCount(0)
  expect(appErrors(faye)).toEqual([])
  await faye.context.close()
})
