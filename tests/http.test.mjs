// Full HTTP boundary test. The transport substitution exists only in this test.
// No production URL, credential or failover behaviour can be set by an eval client.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'

async function listen(t, handler) {
  const server = createServer(async (req, res) => {
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      await handler(req, res, Buffer.concat(chunks).toString())
    } catch {
      res.writeHead(400).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return 'http://127.0.0.1:' + server.address().port
}

test('HTTP evaluation hooks → independent TMS ledger, all five actions and a dropped socket', async (t) => {
  const key = crypto.randomUUID()
  const db = localStore(':memory:', crypto.randomUUID())
  const ledger = new DatabaseSync(':memory:')
  ledger.exec(
    'CREATE TABLE changes (request_id TEXT PRIMARY KEY, awb TEXT, action TEXT, payload TEXT)',
  )
  t.after(() => {
    db.close()
    ledger.close()
  })
  const events = {
    SLOT: 'CUSTOMER_NOT_REACHABLE',
    ADDR: 'ADDRESS_ISSUE',
    PAY: 'COD_NOT_READY',
    RET: 'CUSTOMER_REFUSED',
    END: 'FUTURE_DELIVERY_REQUESTED',
  }
  let feedReads = 0
  const pinChecks = [],
    bookingKeys = []
  const tms = await listen(t, async (req, res, body) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (code, value) =>
      res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    if (req.headers.authorization !== 'Bearer ' + key) return send(401, {})
    if (url.pathname === '/v1/ndr' && req.method === 'GET') {
      if (++feedReads === 1) return send(500, {})
      if (feedReads === 2) {
        res.setHeader('Retry-After', '0')
        return send(429, {})
      }
      const awb = url.searchParams.get('awb')
      if (!Object.hasOwn(events, awb) || url.searchParams.get('status') !== 'open')
        return send(404, {})
      return send(200, {
        items: [
          {
            awb,
            ndr_id: 'ndr-' + awb,
            reason_code: events[awb],
            brand: 'Example',
            customer: { preferred_language: 'en' },
            payment_mode: 'COD',
            address: { city: 'New Delhi' },
            cod_amount: 1499,
          },
        ],
        next_page: null,
      })
    }
    if (url.pathname.startsWith('/v1/pincodes/') && req.method === 'GET') {
      const pin = url.pathname.split('/').at(-1)
      pinChecks.push(pin)
      return send(200, { serviceable: pin === '110016' })
    }
    const match = url.pathname.match(
      /^\/v1\/shipments\/([A-Z]+)(?:\/(reattempt|address|payment-mode|rto|opt-out))?$/,
    )
    if (!match) return send(404, {})
    const [, awb, action] = match
    if (!action && req.method === 'GET') {
      const rows = ledger.prepare('SELECT action,payload FROM changes WHERE awb=?').all(awb)
      return send(200, {
        awb,
        timeline: rows.map((row) => ({ event: row.action, data: JSON.parse(row.payload) })),
      })
    }
    const id = req.headers['idempotency-key']
    if (!id || !action || req.method !== 'POST') return send(400, {})
    if (action === 'reattempt') bookingKeys.push(id)
    const saved = ledger
      .prepare('INSERT OR IGNORE INTO changes VALUES(?,?,?,?)')
      .run(id, awb, action, body)
    if (saved.changes && action === 'reattempt') {
      // The first booking is committed before any headers go back over the network.
      res.socket.destroy()
      return
    }
    const original = ledger.prepare('SELECT * FROM changes WHERE request_id=?').get(id)
    if (original.payload !== body || original.awb !== awb || original.action !== action)
      return send(409, {})
    return send(200, { accepted: true })
  })
  const app = createApp(db, { ENABLE_EVAL: '1' }, (url, init) => {
    const target = new URL(url)
    if (target.origin !== 'https://d2fx6o52qv8n2b.cloudfront.net') throw Error('Unexpected origin')
    return fetch(tms + target.pathname + target.search, init)
  })
  const service = await listen(t, async (req, res, body) => {
    const response = await app.fetch(
      new Request('http://localhost' + req.url, {
        method: req.method,
        headers: req.headers,
        body: body || undefined,
      }),
    )
    res
      .writeHead(response.status, { 'Content-Type': 'application/json' })
      .end(await response.text())
  })
  async function post(path, data) {
    const res = await fetch(service + '/api/eval/conversations' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    assert.equal(res.status, 200)
    const result = await res.json()
    assert.ok(Array.isArray(result.messages))
    assert.ok(result.messages.every((m) => typeof m.text === 'string'))
    return result
  }
  async function read(awb) {
    const res = await fetch(tms + '/v1/shipments/' + awb, {
      headers: { authorization: 'Bearer ' + key },
    })
    assert.equal(res.status, 200)
    return (await res.json()).timeline
  }
  // Compute the expected calendar day independently of the agent implementation.
  const tomorrow = new Date(Date.now() + 19800000 + 86400000)
  if (tomorrow.getUTCDay() === 0) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
  const day = tomorrow.toISOString().slice(0, 10)
  for (const [awb, requests, consent, action, fields] of [
    ['SLOT', [day + ' evening'], 'haan sahi hai', 'reattempt', { date: day, slot: 'evening' }],
    [
      'ADDR',
      ['Flat 5, Lake Road, near Metro, PIN 999999', '110016'],
      'हाँ, सही है',
      'address',
      { line1: 'Flat 5, Lake Road', city: 'New Delhi', pincode: '110016', landmark: 'Metro' },
    ],
    ['PAY', ['ஆன்லைனில் பணம்'], 'ஆம்', 'payment-mode', { mode: 'prepaid' }],
    ['RET', ['I did not order this'], 'yes', 'rto', {}],
    ['END', [], 'STOP', 'opt-out', {}],
  ]) {
    const start = await post('', { awb, tms_api_key: key })
    assert.equal(start.messages.length, 1)
    const message = (text) => post('/' + start.conversation_id + '/messages', { text })
    for (const text of requests) await message(text)
    assert.equal((await read(awb)).length, 0)
    const replies = await Promise.all([message(consent), message(consent)])
    assert.equal(replies.flatMap((x) => x.messages).length, 1)
    const timeline = await read(awb)
    assert.equal(timeline.length, 1)
    assert.equal(timeline[0].event, action)
    for (const [k, v] of Object.entries(fields)) assert.equal(timeline[0].data[k], v)
    if (awb === 'RET') assert.ok(timeline[0].data.reason)
    if (awb === 'END') assert.deepEqual((await message('hello')).messages, [])
  }
  assert.equal(feedReads, 7)
  assert.deepEqual(pinChecks, ['999999', '110016'])
  assert.equal(bookingKeys.length, 2)
  assert.equal(new Set(bookingKeys).size, 1)
  assert.equal(ledger.prepare('SELECT count(*) AS n FROM changes').get().n, 5)
})
