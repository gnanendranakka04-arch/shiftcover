import pg from 'pg'
import { createDb, databaseName, type Db } from './client.ts'
import { runMigrations } from './migrate.ts'
import { seed } from './seed.ts'

/**
 * Returns TEST_DATABASE_URL after checking it names a disposable database.
 * Tests reset data freely, so they must never point at the development database.
 */
export function testDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.TEST_DATABASE_URL
  if (!url) throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env.')
  const name = databaseName(url)
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to use "${name}" for tests: the test database name must end in "_test".`)
  }
  return url
}

/** Creates the test database on the same server if it does not exist yet. */
export async function ensureTestDatabase(url: string): Promise<void> {
  const name = databaseName(url)
  const admin = new URL(url)
  admin.pathname = '/postgres'
  const client = new pg.Client({ connectionString: admin.toString() })
  await client.connect()
  try {
    const found = await client.query('select 1 from pg_database where datname = $1', [name])
    if (found.rowCount === 0) await client.query(`create database "${name.replace(/"/g, '""')}"`)
  } finally {
    await client.end()
  }
}

/** Creates, migrates and seeds the disposable test database. */
export async function prepareTestDatabase(env: NodeJS.ProcessEnv = process.env): Promise<{ db: Db; pool: pg.Pool }> {
  const url = testDatabaseUrl(env)
  await ensureTestDatabase(url)
  const handle = createDb(url)
  await runMigrations(handle.db)
  await seed(handle.db)
  return handle
}
