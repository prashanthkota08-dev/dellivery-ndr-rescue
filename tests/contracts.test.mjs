import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'
import { demoEvent } from '../src/demo.mjs'
import { start, receive } from '../src/agent.mjs'
import { receipt } from '../src/receipts.mjs'

test('Payment links, confirmed returns and opt-outs use their sandbox event names', async () => {
  for (const [action, event, status] of [
    ['prepaid', 'PAYMENT_LINK_SENT', 'NDR'],
    ['opt_out', 'CUSTOMER_OPTED_OUT', 'NDR'],
    ['rto', 'RTO_CONFIRMED', 'RTO_CONFIRMED'],
  ]) {
    const c = { key: 'sandbox', awb: 'S1', trace: [{ action }], outcome: { action } }
    const r = await receipt(null, c, {
      shipment: async () => ({
        awb: 'S1',
        status,
        payment_mode: 'PREPAID_PENDING',
        timeline: [{ event: 'DELIVERY_FAILED' }, { event }],
      }),
    })
    assert.equal(r.matchingEvents, 1)
    assert.equal(r.paymentMode, 'PREPAID_PENDING')
    assert.equal(r.status, status)
    assert.equal(r.terminal, null)
  }
})
test('Inline chat updates only expose the customer view, with fresh confirmation and pending payment', async (t) => {
  const { open, api, db } = setup(t)
  const { conversation_id: id } = await open('LINK')
  const path = 'chat/' + id
  const first = await api(path, { text: 'Send a link', includeView: true })
  assert.deepEqual(first.view, await api(path))
  const next = await api(path, {
    text: 'Yes, please send the link',
    includeView: true,
    offerVersion: first.view.offerVersion,
  })
  assert.deepEqual(next.view, await api(path))
  assert.match(next.messages[0].text, /Payment is pending/)
  assert.equal((await db.read(id)).mode, 'PREPAID_PENDING')
  assert.equal((await api('ops')).rows[0].paymentPending, true)
  for (const field of ['trace', 'key', 'contact', 'scope', 'history', 'awb', 'outcome', 'ndr'])
    assert.equal(next.view[field], undefined)
})

const monday = Date.parse('2026-12-14T05:00Z')
function setup(t) {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const calls = []
  const app = createApp(db, { ENABLE_EVAL: '1' }, async (url, r) => {
    const path = new URL(url).pathname
    calls.push({ path, body: r.body ? JSON.parse(r.body) : null, id: r.headers['Idempotency-Key'] })
    if (path === '/v1/ndr') {
      const awb = new URL(url).searchParams.get('awb')
      const e = demoEvent(1, monday)
      e.customer.phone = awb === 'NATIONAL' ? '+91 00000-00000' : '0000000000'
      return Response.json({ items: [{ ...e, awb, ndr_id: 'ndr-' + awb }] })
    }
    if (path.startsWith('/v1/pincodes'))
      return Response.json({ serviceable: path.endsWith('/110016') })
    return Response.json({ success: true })
  })
  const api = async (path, data, key = 'tenant') => {
    const r = await app.fetch(
      new Request('https://desk/api/' + path, {
        method: data ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          'x-tms-key': key,
          'x-desk-id': 'x'.repeat(32),
        },
        body: data ? JSON.stringify(data) : undefined,
      }),
    )
    assert.equal(r.status, 200)
    return r.json()
  }
  const open = (awb) => api('eval/conversations', { awb, tms_api_key: 'tenant' })
  const chat = (id, text) => api('eval/conversations/' + id + '/messages', { text })
  return { db, calls, api, open, chat }
}
test('address serviceability and explicit consent are checked before write', async (t) => {
  const { calls, open, chat } = setup(t)
  const { conversation_id: id } = await open('TEST01')
  await chat(id, 'Flat 10, Park Street, landmark: SBI ATM, PIN 11001')
  assert.equal(calls.length, 1)
  await chat(id, '999999')
  await chat(id, '110016')
  assert.ok(!calls.some((x) => x.body))
  await chat(id, 'haan sahi hai')
  assert.deepEqual(
    calls.map((c) => c.path),
    ['/v1/ndr', '/v1/pincodes/999999', '/v1/pincodes/110016', '/v1/shipments/TEST01/address'],
  )
  assert.deepEqual(calls.at(-1).body, {
    line1: 'Flat 10, Park Street',
    landmark: 'SBI ATM',
    pincode: '110016',
    city: 'New Delhi',
  })
})
test('STOP prevents outreach to a different NDR for this contact', async (t) => {
  const { calls, open, chat } = setup(t)
  const { conversation_id: id } = await open('TEST01')
  assert.equal((await chat(id, 'STOP')).messages.length, 1)
  assert.equal((await chat(id, 'hello')).messages.length, 0)
  assert.equal((await open('TEST02')).messages.length, 0)
  assert.deepEqual(
    calls.filter((x) => x.body).map((x) => x.path),
    ['/v1/shipments/TEST01/opt-out'],
  )
})
test('Contact suppression cancels a queued reminder across phone formats before any further read', async (t) => {
  const { open, chat, api, db } = setup(t)
  const a = await open('LOCAL')
  const b = await open('NATIONAL')
  const queued = await db.read(b.conversation_id)
  assert.ok(queued.queuedReminder)
  await chat(a.conversation_id, 'STOP')
  queued.reminderAt = Date.now() - 5000
  await db.save(queued)
  const desk = await api('ops')
  assert.ok(desk.rows.every((x) => x.state === 'opted_out' && x.outbound <= 2))
  const view = await api('chat/' + b.conversation_id)
  assert.equal(view.messages.length, 1)
  assert.equal(view.stopped, true)
  assert.equal((await db.read(b.conversation_id)).queuedReminder, undefined)
})

test('Only a matching terminal TMS status counts as a scan, and demo scans are tenant-isolated', async (t) => {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const e = demoEvent(0, Date.now())
  let status = 'RTO_INITIATED',
    awb = e.awb
  const app = createApp(db, { ENABLE_EVAL: '1' }, async (url, req) => {
    if (new URL(url).pathname === '/v1/ndr') return Response.json({ items: [e] })
    if (req.method === 'POST') return Response.json({ success: true })
    return Response.json({
      data: { shipment: { awb, status, attempt_no: 2 }, timeline: [{ event: 'reattempt' }] },
    })
  })
  async function call(path, body, http = 200) {
    const res = await app.fetch(
      new Request('https://test/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          'x-desk-id': 'x'.repeat(32),
          'x-tms-key': 'check',
        },
        body: body && JSON.stringify(body),
      }),
    )
    assert.equal(res.status, http)
    return res.json()
  }
  const { conversation_id: id } = await call('eval/conversations', { awb, tms_api_key: 'check' })
  const ref = 'ops/' + id
  const first = await call(ref)
  for (const text of [first.dates.at(-1) + ' morning', 'yes'])
    await call('eval/conversations/' + id + '/messages', { text })
  const verify = (http) => call(ref, { command: 'verify' }, http)
  await call(ref, { command: 'simulate_scan', result: 'delivered' }, 409)
  assert.equal((await verify()).terminal, null)
  status = 'DELIVERED'
  awb = 'OTHER'
  await verify(502)
  awb = undefined
  assert.equal((await verify()).terminal, null)
  awb = e.awb
  assert.equal((await verify()).terminal, 'delivered')
  assert.equal((await verify()).matchingEvents, 1)
  const c = await call(ref)
  assert.equal(c.scan.nextAttempt, true)
  assert.equal(c.history.filter((h) => h.label.includes('final status')).length, 1)
  status = 'RTO_COMPLETED'
  await verify(409)
  assert.equal((await call('ops')).rows[0].scan.result, 'delivered')
})
test('Tamil prepaid then new Hindi return route to separate TMS paths', async (t) => {
  const { open, chat, calls, api } = setup(t)
  const a = await open('PAY'),
    b = await open('RET')
  const offer = await chat(a.conversation_id, 'ஆன்லைனில் செலுத்தலாமா?')
  assert.match(offer.messages[0].text, /ஆன்லைனில்/)
  await chat(a.conversation_id, 'ஆம், சரி')
  await chat(b.conversation_id, 'मुझे नहीं चाहिए, वापस भेज दो')
  await chat(b.conversation_id, 'जी हाँ')
  const [payment, rto] = calls.filter((x) => x.body)
  assert.equal(payment.path, '/v1/shipments/PAY/payment-mode')
  assert.deepEqual(payment.body, { mode: 'prepaid' })
  assert.equal(rto.path, '/v1/shipments/RET/rto')
  assert.ok(rto.id && payment.id && payment.id !== rto.id)
  assert.equal((await api('ops')).rows.length, 2)
  assert.equal((await api('ops', null, 'different')).rows.length, 0)
})
test('ambiguous slots require clarification before consent', async () => {
  const c = start(demoEvent(0, monday), 'demo', monday)
  await receive(c, 'Tomorrow morning or evening', {}, monday)
  assert.equal(c.offer, undefined)
  await receive(c, 'Evening', {}, monday)
  assert.equal(c.offer.payload.slot, 'evening')
  assert.equal(c.offer.payload.date, '2026-12-15')
})
