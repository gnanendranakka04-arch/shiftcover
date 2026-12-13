import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type pg from 'pg'
import { buildApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { createDb, type Db } from '../src/db/client.ts'
import { seed } from '../src/db/seed.ts'
import { prepareTestDatabase, testDatabaseUrl } from '../src/db/test-database.ts'

export type Harness = {
  app: FastifyInstance
  db: Db
  pool: pg.Pool
  /** Simulates a server restart: closes the app and pool, then starts fresh ones on the same database. */
  restart(): Promise<void>
  close(): Promise<void>
}

export async function startHarness(): Promise<Harness> {
  const handle = await prepareTestDatabase()
  const config = loadConfig(
    { ...process.env, NODE_ENV: 'test', DATABASE_URL: testDatabaseUrl() },
    { demoSignIn: true, logLevel: 'silent' },
  )
  const harness: Harness = {
    app: await buildApp(config, handle.db),
    db: handle.db,
    pool: handle.pool,
    async restart() {
      await harness.app.close()
      await harness.pool.end()
      const next = createDb(testDatabaseUrl())
      harness.db = next.db
      harness.pool = next.pool
      harness.app = await buildApp(config, next.db)
    },
    async close() {
      await harness.app.close()
      await harness.pool.end()
    },
  }
  return harness
}

export async function resetData(h: Harness): Promise<void> {
  await seed(h.db)
}

export async function signIn(h: Harness, staffId: string): Promise<string> {
  const res = await h.app.inject({ method: 'POST', url: '/auth/demo-sign-in', payload: { staffId } })
  if (res.statusCode !== 201) throw new Error(`Sign-in failed for ${staffId}: ${res.body}`)
  return res.json<{ token: string }>().token
}

type CallOptions = { body?: unknown; key?: string | null; headers?: Record<string, string> }

/** Calls the API as a signed-in user. Mutations get a fresh Idempotency-Key unless one is given. */
export async function call(h: Harness, token: string | null, method: 'GET' | 'POST' | 'PUT', url: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { ...options.headers }
  if (token) headers.authorization = `Bearer ${token}`
  if (method !== 'GET' && options.key !== null) headers['idempotency-key'] = options.key ?? randomUUID()
  const res = await h.app.inject({
    method,
    url,
    headers,
    ...(options.body === undefined ? {} : { payload: options.body as object }),
  })
  let json: any
  try {
    json = res.body ? JSON.parse(res.body) : null
  } catch {
    json = null
  }
  return { status: res.statusCode, json, headers: res.headers }
}

export async function rows<T = Record<string, unknown>>(h: Harness, text: string, values: unknown[] = []): Promise<T[]> {
  const result = await h.pool.query(text, values)
  return result.rows as T[]
}
