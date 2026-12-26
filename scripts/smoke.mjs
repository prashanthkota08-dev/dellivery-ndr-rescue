// Run only against the challenge sandbox. Never print keys, shipment data or raw replies.
import { origin, TMS, sleep } from '../src/tms.mjs'
import { localStore } from '../src/local.mjs'
import { ist, validDay } from '../src/nlu.mjs'
import assert from 'node:assert/strict'

const base = (process.argv[2] || 'http://127.0.0.1:8787').replace(/\/$/, '')
const scope = new URL(base)
if (scope.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(scope.hostname))
  throw Error('Require HTTPS')
const store = localStore(':memory:', crypto.randomUUID())
async function tenant() {
  const id = crypto.randomUUID()
  for (let i = 0; i < 4; i++) {
    const r = await fetch(origin + '/sandbox/tenants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id },
      body: JSON.stringify({ name: 'RescueDesk-' + id.slice(0, 8) }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    const result = await r.json()
    if (r.ok && result.api_key) return result.api_key
    console.log('Sandbox tenant creation', r.status, result.error?.code || 'unknown schema')
    if (r.status < 500) break
    await sleep(600 * 2 ** i)
  }
  throw Error('tenant unavailable')
}
async function send(path, data) {
  const r = await fetch(base + '/api/eval/conversations' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    redirect: 'error',
  })
  if (!r.ok) throw Error('hook HTTP ' + r.status)
  const res = await r.json()
  assert.ok(Array.isArray(res.messages))
  return res
}
try {
  const health = await (await fetch(base + '/api/health')).json()
  assert.equal(health.eval, true)
  console.log('Eval enabled')
  const key = process.env.SMOKE_TMS_KEY || (await tenant())
  const tms = new TMS(key, store)
  const { items } = await tms.page()
  const entry = items.find((x) => x.reason_code === 'CUSTOMER_NOT_REACHABLE')
  if (!entry) throw Error('no eligible test event')
  const { awb } = entry
  const c = await send('', { awb, tms_api_key: key })
  assert.ok(c.conversation_id && c.messages[0]?.text)
  const message = (text) => send('/' + c.conversation_id + '/messages', { text })
  const day = [1, 2].find((i) => validDay(ist(Date.now(), i), Date.now()))
  const date = ist(Date.now(), day)
  await message(date + ' evening')
  const receipt = await message('yes, correct')
  assert.ok(receipt.messages.length)
  await message('yes')
  const s = await tms.shipment(awb)
  const serialized = JSON.stringify(s)
  assert.ok(serialized.includes(date) && serialized.toLowerCase().includes('evening'))
  const timeline = s.timeline || s.shipment?.timeline
  if (timeline)
    assert.equal(
      timeline.filter((x) => /reattempt/i.test(x.event || x.type || x.action || '')).length,
      1,
    )
  console.log('PASS · TMS read-back verified', { timelineChecked: !!timeline })
} catch (e) {
  console.error('Smoke check incomplete:', e.code || e.message)
  process.exitCode = 1
} finally {
  store.close()
}
