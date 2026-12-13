import { randomUUID } from 'node:crypto'
import { expect, type Browser, type BrowserContext, type Page, type APIRequestContext } from '@playwright/test'
import { API_URL } from '../playwright.config'

export type Person = { context: BrowserContext; page: Page; consoleErrors: string[] }

/** A separate browser context per person: separate storage, so separate server sessions. */
export async function openAs(browser: Browser, staffId: string, options: { viewport?: { width: number; height: number } } = {}): Promise<Person> {
  const context = await browser.newContext(options.viewport ? { viewport: options.viewport } : {})
  const page = await context.newPage()
  const consoleErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('pageerror', error => consoleErrors.push(error.message))
  await page.goto('/')
  await page.getByTestId(`sign-in-${staffId}`).click()
  await expect(page.getByTestId('signed-in-as')).toBeVisible()
  return { context, page, consoleErrors }
}

/**
 * Console errors, minus the ones a test causes on purpose: the browser itself logs
 * dropped connections (net::ERR_...) and any HTTP status the test expects, such as a 409.
 */
export function appErrors(person: Person, expectedStatuses: number[] = []): string[] {
  return person.consoleErrors.filter(text => {
    if (/net::ERR_/.test(text)) return false
    const status = /status of (\d{3})/.exec(text)?.[1]
    return !(status && expectedStatuses.includes(Number(status)))
  })
}

/** Direct API access for test setup and for checking the server state behind the UI. */
export class Api {
  private readonly request: APIRequestContext
  private readonly token: string

  constructor(request: APIRequestContext, token: string) {
    this.request = request
    this.token = token
  }

  static async signIn(request: APIRequestContext, staffId: string): Promise<Api> {
    const res = await request.post(`${API_URL}/auth/demo-sign-in`, { data: { staffId } })
    expect(res.status()).toBe(201)
    return new Api(request, (await res.json()).token)
  }

  async get(path: string): Promise<any> {
    const res = await this.request.get(`${API_URL}${path}`, { headers: { authorization: `Bearer ${this.token}` } })
    expect(res.ok(), `${path}: ${res.status()}`).toBeTruthy()
    return res.json()
  }

  async send(method: 'POST' | 'PUT', path: string, data: unknown = {}): Promise<{ status: number; json: any }> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      data,
      headers: { authorization: `Bearer ${this.token}`, 'idempotency-key': randomUUID() },
    })
    const text = await res.text()
    return { status: res.status(), json: text ? JSON.parse(text) : null }
  }

  async rooms(): Promise<number[]> {
    return (await this.get('/me/dashboard')).rooms.map((entry: { room: number }) => entry.room)
  }
}

export async function resetDemo(request: APIRequestContext): Promise<void> {
  const dana = await Api.signIn(request, 'dana')
  const res = await dana.send('POST', '/demo/reset')
  expect(res.status).toBe(204)
}

/** Ben asks Asha to cover 14 and 16 and Asha accepts, through the API. Returns the cover ID. */
export async function startCoverViaApi(request: APIRequestContext): Promise<string> {
  const ben = await Api.signIn(request, 'ben')
  const asha = await Api.signIn(request, 'asha')
  const created = await ben.send('POST', '/covers', { covererId: 'asha', rooms: [14, 16] })
  expect(created.status).toBe(201)
  const id = created.json.cover.id as string
  expect((await asha.send('POST', `/covers/${id}/accept`)).status).toBe(200)
  return id
}

export async function requestReturnViaApi(request: APIRequestContext, coverId: string): Promise<void> {
  const asha = await Api.signIn(request, 'asha')
  const { preview } = await asha.get(`/covers/${coverId}/handover-preview`)
  expect((await asha.send('POST', `/covers/${coverId}/request-return`, { previewVersion: preview.version })).status).toBe(200)
}

export function roomRow(page: Page, room: number) {
  return page.getByTestId(`room-row-${room}`)
}

/** The room numbers shown in the "Rooms you receive alerts for" list, in order. */
export async function shownRooms(page: Page): Promise<number[]> {
  const ids = await page.getByTestId('room-list').locator('[data-testid^="room-row-"]').evaluateAll(nodes =>
    nodes.map(node => Number(node.getAttribute('data-testid')?.replace('room-row-', ''))),
  )
  return ids
}

/** Uses the "Check a room" form and waits for the expected answer from the server. */
export async function expectRoomCheck(page: Page, room: number, receives: boolean, reason?: string): Promise<void> {
  await page.getByTestId('room-check-input').fill(String(room))
  await page.getByTestId('room-check-button').click()
  const result = page.getByTestId('room-check-result')
  const answer = receives
    ? `Yes. You would receive a simulated alert for room ${room}.`
    : `No. You would not receive alerts for room ${room} right now.`
  await expect(result).toContainText(answer)
  if (reason) await expect(result).toContainText(reason)
}
