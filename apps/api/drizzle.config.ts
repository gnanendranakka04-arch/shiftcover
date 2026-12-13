import { defineConfig } from 'drizzle-kit'

// Only `drizzle-kit generate` uses this file. It writes SQL migrations to ./drizzle,
// which `npm run db:migrate` applies. Generating does not need a database connection.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
})
