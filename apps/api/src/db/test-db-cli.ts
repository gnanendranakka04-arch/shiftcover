// Used by the browser tests: `node src/db/test-db-cli.ts` creates, migrates and seeds the `_test` database.
import { databaseName } from './client.ts'
import { prepareTestDatabase, testDatabaseUrl } from './test-database.ts'

const { pool } = await prepareTestDatabase()
await pool.end()
console.log(`Test database "${databaseName(testDatabaseUrl())}" is migrated and seeded.`)
