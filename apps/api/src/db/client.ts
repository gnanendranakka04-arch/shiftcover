import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import * as schema from './schema.ts'

export type Db = NodePgDatabase<typeof schema>
/** A transaction handle. Every write in this API goes through one. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export function createDb(databaseUrl: string): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 })
  const db = drizzle({ client: pool, schema, casing: 'snake_case' })
  return { db, pool }
}

/** Database name from a connection string, used by the test-database guard. */
export function databaseName(databaseUrl: string): string {
  return decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''))
}
