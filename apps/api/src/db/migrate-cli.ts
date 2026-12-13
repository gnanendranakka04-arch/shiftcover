import { loadConfig } from '../config.ts'
import { createDb, databaseName } from './client.ts'
import { runMigrations } from './migrate.ts'

const url = process.argv.includes('--test')
  ? (process.env.TEST_DATABASE_URL ?? '')
  : loadConfig().databaseUrl
const { db, pool } = createDb(url)
try {
  await runMigrations(db)
  console.log(`Migrations applied to database "${databaseName(url)}".`)
} finally {
  await pool.end()
}
