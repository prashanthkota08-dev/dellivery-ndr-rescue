import { createServer } from 'node:http'
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { localStore } from './src/local.mjs'
import { createApp } from './src/app.mjs'
import { configureVoice } from './telephony.mjs'

if (existsSync('.env')) process.loadEnvFile()
const env = process.env
const dir = env.DATA_DIR || '.data'
mkdirSync(dir, { recursive: true, mode: 0o700 })
if (!env.STORAGE_SECRET) {
  if (!existsSync(dir + '/secret'))
    writeFileSync(dir + '/secret', randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  env.STORAGE_SECRET = readFileSync(dir + '/secret', 'utf8')
}
const db = localStore(
  dir + '/ops.sqlite',
  env.STORAGE_SECRET,
  Number(env.REMINDER_MINUTES || 60) * 60000,
)
const app = createApp(db, env, fetch, { provider: await configureVoice(env, db) })
const files = {
  '/icons.json': ['icons.json', 'application/json'],
  '/lucide-LICENSE.txt': ['lucide-LICENSE.txt', 'text/plain'],
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/desk.js': ['desk.js', 'text/javascript'],
  '/logo.svg': ['logo.svg', 'image/svg+xml'],
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    )
    if (Object.hasOwn(files, url.pathname)) {
      const [name, mime] = files[url.pathname]
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' })
      return res.end(readFileSync(new URL('public/' + name, import.meta.url)))
    }
    const parts = []
    let size = 0
    for await (const bytes of req) {
      size += bytes.length
      if (size > 8192) {
        res.writeHead(413)
        return res.end()
      }
      parts.push(bytes)
    }
    const r = await app.fetch(
      new Request(url, {
        method: req.method,
        headers: req.headers,
        body: parts.length ? Buffer.concat(parts) : undefined,
      }),
    )
    res.writeHead(r.status, Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch {
    res.writeHead(400)
    res.end()
  }
})
const port = Number(env.PORT || 8787),
  host = env.HOST || '127.0.0.1'
server.listen(port, host, () => console.log('Rescue desk http://' + host + ':' + port))
function loop(job, delay) {
  async function run() {
    try {
      await job()
    } catch {
      console.warn('Background job delayed. Retrying on next interval.')
    }
    setTimeout(run, delay).unref()
  }
  run()
}
loop(app.timers, 5000)
if (env.TMS_API_KEY) loop(() => app.poll(40), 60000)
