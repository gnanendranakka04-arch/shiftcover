import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required. Copy .env.example to .env.'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:8081,http://127.0.0.1:8081'),
  DEMO_SIGN_IN: z.enum(['true', 'false']).default('false'),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(72).default(12),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
})

export type Config = {
  env: 'development' | 'test' | 'production'
  databaseUrl: string
  host: string
  port: number
  corsOrigins: string[]
  /** Demo identity sign-in. Never enabled when NODE_ENV is production. */
  demoSignIn: boolean
  sessionTtlMs: number
  logLevel: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const parsed = EnvSchema.parse(env)
  return {
    env: parsed.NODE_ENV,
    databaseUrl: parsed.DATABASE_URL,
    host: parsed.API_HOST,
    port: parsed.API_PORT,
    corsOrigins: parsed.CORS_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean),
    demoSignIn: parsed.DEMO_SIGN_IN === 'true' && parsed.NODE_ENV !== 'production',
    sessionTtlMs: parsed.SESSION_TTL_HOURS * 60 * 60 * 1000,
    logLevel: parsed.LOG_LEVEL,
    ...overrides,
  }
}
