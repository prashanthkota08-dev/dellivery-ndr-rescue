import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'
import { digest } from '../src/tms.mjs'

const events = readFileSync(
  join(process.argv[2] || process.env.PILOT_DIR || '.', 'ndr_events.jsonl'),
  'utf8',
)
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line))
const db = localStore(':memory:', crypto.randomUUID())
const key = crypto.randomUUID(),
  env = { TMS_API_KEY: key, OPS_TOKEN: crypto.randomUUID() }
let reads = 0
// Skip sleeping in this offline throughput check. The sliding window has its own test.
db.permit = async () => {}
const app = createApp(db, env, async (url, req) => {
  assert.equal(req.headers.Authorization, 'Bearer ' + key)
  const page = new URL(url).searchParams
  const size = Number(page.get('per_page')),
    n = Number(page.get('page'))
  assert.equal(size, 50)
  assert.equal(req.method, 'GET')
  reads++
  return Response.json({
    items: events.slice((n - 1) * size, n * size),
    next_page: n * size < events.length ? n + 1 : null,
  })
})
const unique = new Set(events.map((x) => x.ndr_id)).size
assert.equal(await app.poll(100), events.length)
assert.equal(await app.poll(100), events.length)
const rows = await db.list(await digest(key))
assert.equal(rows.length, unique)
assert.ok(rows.every((x) => x.outbound === 1 && x.state === 'waiting'))
assert.equal(reads, Math.ceil(events.length / 50) * 2)
console.log({
  events: events.length,
  scans: 2,
  pages: reads,
  conversations: rows.length,
  duplicateGreetings: 0,
})
db.close()
