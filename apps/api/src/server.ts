import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createDb } from './db/client.ts'

const config = loadConfig()
const { db, pool } = createDb(config.databaseUrl)
const app = await buildApp(config, db)

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Shutting down')
  await app.close()
  await pool.end()
  process.exit(0)
}
process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))

try {
  await app.listen({ host: config.host, port: config.port })
  app.log.info(`ShiftCover API on http://${config.host}:${config.port} (demo sign-in ${config.demoSignIn ? 'on' : 'off'})`)
} catch (error) {
  app.log.error(error)
  await pool.end()
  process.exit(1)
}
