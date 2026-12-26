import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'
import { demoEvent } from '../src/demo.mjs'
import { start, receive } from '../src/agent.mjs'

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
      e.customer.phone = '0000000000'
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
