// Builds the production web bundle for the browser tests and serves it as a single-page app.
// The bundle talks to the test API on E2E_API_URL; nothing here touches the development database.
import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const outDir = resolve(here, '.web-build')
const clientDir = resolve(here, '../apps/client')
const port = Number(process.env.E2E_WEB_PORT ?? 8090)
const apiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:4100'

if (process.env.E2E_SKIP_BUILD !== '1' || !existsSync(join(outDir, 'index.html'))) {
  console.log(`Building web bundle for ${apiUrl}…`)
  const result = spawnSync(`npx expo export --platform web --output-dir "${outDir}" --clear`, {
    cwd: clientDir,
    env: { ...process.env, EXPO_PUBLIC_API_URL: apiUrl, CI: '1' },
    stdio: 'inherit',
    shell: true,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
}

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  let file = normalize(join(outDir, path))
  if (!file.startsWith(outDir) || !existsSync(file) || statSync(file).isDirectory()) {
    file = join(outDir, 'index.html') // single-page app fallback
  }
  response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
  createReadStream(file).pipe(response)
}).listen(port, '127.0.0.1', () => console.log(`Serving ${outDir} on http://127.0.0.1:${port}`))
