// Run only against the challenge sandbox. Never print keys, shipment data or raw replies.
import { origin, TMS, sleep } from '../src/tms.mjs'
import { localStore } from '../src/local.mjs'
import { ist, validDay } from '../src/nlu.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

if (existsSync('.env')) process.loadEnvFile()

const base = (process.argv[2] || 'http://127.0.0.1:8787').replace(/\/$/, '')
const scope = new URL(base)
if (scope.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(scope.hostname))
  throw Error('Require HTTPS')
const store = localStore(':memory:', crypto.randomUUID())
const full = process.argv.includes('--all')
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
  // The full drill always uses a new, disposable tenant, even if .env has a key.
  const key = (!full && process.env.SMOKE_TMS_KEY) || (await tenant())
  const tms = new TMS(key, store)
  let entry
  const available = []
  for await (const page of tms.pages()) {
    available.push(
      ...page.items.filter(
        (x) => x.payment_mode === 'COD' && !x.opted_out && !x.customer?.opted_out,
      ),
    )
    entry = page.items.find(
      (x) => x.reason_code === 'CUSTOMER_NOT_REACHABLE' && !x.opted_out && !x.customer?.opted_out,
    )
    if (
      entry &&
      (!full ||
        ['ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'].every(
          (reason) => available.some((x) => x.reason_code === reason),
        ))
    )
      break
  }
  if (!entry) throw Error('no eligible test event')
  const { awb } = entry
  const shipment = async () => {
    const res = await tms.shipment(awb)
    const data = res.data || res
    const s = data.shipment || data
    if (s.awb && s.awb !== awb) throw Error('shipment mismatch')
    const history = res.timeline || data.timeline || s.timeline
    if (!Array.isArray(history)) throw Error('timeline unavailable')
    return history.filter((x) =>
      /reattempt|reschedul/i.test(
        String(x.event || x.type || x.action || '').replace(/[^a-z]/gi, ''),
      ),
    )
  }
  const before = await shipment()
  const counts = new Map()
  for (const row of before) {
    const id = JSON.stringify(row)
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  const c = await send('', { awb, tms_api_key: key })
  assert.ok(c.conversation_id && c.messages[0]?.text)
  const message = (text) => send('/' + c.conversation_id + '/messages', { text })
  const day = [1, 2].find((i) => validDay(ist(Date.now(), i), Date.now()))
  const date = ist(Date.now(), day)
  await message(date + ' evening')
  const receipt = await message('yes, correct')
  assert.ok(receipt.messages.length)
  assert.equal((await message('yes')).messages.length, 0)
  const after = await shipment()
  assert.equal(after.length, before.length + 1)
  const added = after.filter((row) => {
    const id = JSON.stringify(row)
    if (!counts.get(id)) return true
    counts.set(id, counts.get(id) - 1)
    return false
  })
  assert.equal(added.length, 1)
  const serialized = JSON.stringify(added[0]).toLowerCase()
  assert.ok(serialized.includes(date) && serialized.includes('evening'))
  console.log('PASS · one new evening re-attempt in the official TMS after two confirmations')
  if (full) {
    const used = new Set([entry.customer?.phone])
    const desk = crypto.randomUUID()
    async function checkDesk(id) {
      const r = await fetch(base + '/api/ops/' + id, {
        method: 'POST',
        redirect: 'error',
        headers: { 'x-desk-id': desk, 'x-tms-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ command: 'verify' }),
      })
      if (!r.ok) throw Error('Receipt check HTTP ' + r.status)
      const record = await r.json()
      assert.equal(record.source, 'sandbox')
      assert.equal(record.matchingEvents, 1)
      assert.notEqual(record.status, 'Unavailable')
    }
    await checkDesk(c.conversation_id)
    async function verify(reason, turns, consent, check) {
      const item = available.find((x) => x.reason_code === reason && !used.has(x.customer?.phone))
      if (!item) throw Error('No unique test case for ' + reason)
      used.add(item.customer?.phone)
      const read = async () => {
        const r = await tms.shipment(item.awb)
        const s = r.shipment || r.data?.shipment || r.data || r
        if (s.awb !== item.awb || !Array.isArray(s.timeline))
          throw Error('Invalid shipment response')
        return s
      }
      const test = await send('', { awb: item.awb, tms_api_key: key })
      const next = (text) => send('/' + test.conversation_id + '/messages', { text })
      for (const text of turns) assert.ok((await next(text)).messages[0]?.text)
      const prior = await read()
      assert.equal(prior.status, 'NDR')
      assert.equal(prior.opted_out, false)
      assert.equal(prior.payment_mode, 'COD')
      const confirmation = await next(consent)
      assert.equal(confirmation.messages.length, 1)
      assert.equal((await next(consent)).messages.length, 0)
      if (consent === 'STOP')
        assert.equal((await next('please deliver tomorrow')).messages.length, 0)
      const updated = await read()
      const added = updated.timeline.filter(
        (row) =>
          !prior.timeline.some((previous) => JSON.stringify(previous) === JSON.stringify(row)),
      )
      const safe = (code) => (/^[A-Z_]{2,48}$/.test(code) ? code : 'unclassified')
      console.log(
        'Read-back',
        reason,
        safe(updated.status),
        safe(updated.payment_mode),
        added.map((x) => safe(x.event)),
      )
      assert.equal(added.length, 1, 'Expected one new TMS event for ' + reason)
      assert.ok(check(updated, added[0]), 'Unexpected final fields for ' + reason)
      await checkDesk(test.conversation_id)
      console.log('PASS ·', reason, 'verified after duplicate confirmation')
    }
    if (!(await tms.service('110016'))) throw Error('Test PIN unavailable')
    await verify(
      'ADDRESS_ISSUE',
      ['Flat 8, Lake Road, near Central Library, PIN 11001', '110016'],
      'हाँ, सही है',
      (s, row) =>
        String(s.address?.pincode) === '110016' &&
        s.address?.line1 === 'Flat 8, Lake Road' &&
        (s.address?.landmark === 'Central Library' ||
          JSON.stringify(row).includes('Central Library')),
    )
    await verify(
      'COD_NOT_READY',
      ['ஆன்லைனில் பணம் செலுத்த வேண்டும்'],
      'ஆம், சரி',
      (s, row) => row.event === 'PAYMENT_LINK_SENT' && s.payment_mode === 'PREPAID_PENDING',
    )
    await verify(
      'CUSTOMER_REFUSED',
      ['mujhe nahi chahiye, wapas bhej do'],
      'haan sahi hai',
      (s, row) => /RTO|RETURN/i.test(s.status) && /RTO|RETURN/i.test(row.event),
    )
    await verify('FUTURE_DELIVERY_REQUESTED', [], 'STOP', (s) => s.opted_out === true)
    console.log('PASS · all five operations verified on separate disposable sandbox shipments')
  }
} catch (e) {
  console.error('Smoke check incomplete:', e.code || e.message)
  process.exitCode = 1
} finally {
  store.close()
}
