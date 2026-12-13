import { loadConfig } from '../config.ts'
import { createDb, databaseName } from './client.ts'
import { seed } from './seed.ts'

const url = loadConfig().databaseUrl
const { db, pool } = createDb(url)
try {
  await seed(db)
  console.log(`Demo data reset in database "${databaseName(url)}": North Unit (Asha, Ben, Cara, lead Dana) and South Unit (Eli, lead Faye).`)
} finally {
  await pool.end()
}
