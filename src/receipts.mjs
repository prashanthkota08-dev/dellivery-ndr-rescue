import { TMS, endpoints, Failure, digest } from './tms.mjs'
import { simulator } from './demo.mjs'

// Simulated transport has its own receipt store. The client, its retries and
// the pending-write recovery path are the same as for a real sandbox tenant.
export function demoClient(db, c) {
  if (!c.scope.startsWith('demo:') || c.key) throw new Failure(409, 'demo_only')
  const transport = async (url, request) => {
    const path = new URL(url).pathname
    if (path.startsWith('/v1/pincodes/')) {
      return Response.json({ serviceable: await simulator.service(path.split('/').at(-1)) })
    }
    const key = request.headers['Idempotency-Key']
    const action = Object.keys(endpoints).find((a) => path.endsWith('/' + endpoints[a]))
    if (!key || !action || request.method !== 'POST') return new Response(null, { status: 400 })
    const signature = await digest(request.body)
    const id = 'effect:' + c.id + ':' + key
    const result = await db.sql(
      'INSERT OR IGNORE INTO kv(k,v) VALUES(?,?) RETURNING k',
      id,
      JSON.stringify({ action, signature, at: Date.now() }),
    )
    if (result.length && c.dropReceipt && action !== 'opt_out') {
      // The transaction above is durable even when this response is lost.
      throw new TypeError('Simulated response loss')
    }
    if (!result.length && JSON.parse(await db.get(id)).signature !== signature)
      return new Response(null, { status: 409 })
    return Response.json({ accepted: true })
  }
  return new TMS(c.scope, db, transport)
}

export async function receipt(db, c, tms) {
  if (!c.key) {
    // Use indexed point reads for each possible operation. This works in both
    // database adapters without a wildcard scan over unrelated tenants.
    const client = demoClient(db, c)
    const actions = []
    for (const action of Object.keys(endpoints)) {
      const key = await client.writeKey(c, action)
      const saved = await db.get('effect:' + c.id + ':' + key)
      if (saved && JSON.parse(saved).action === action) actions.push(action)
    }
    return { source: 'simulation', effects: actions.length, actions }
  }
  const raw = await tms.shipment(c.awb)
  const ship = raw.shipment || raw.data?.shipment || raw.data || raw
  if (ship.awb && ship.awb !== c.awb) throw new Failure(502, 'mismatched_awb')
  const timeline = raw.timeline || ship.timeline
  // Allowlist status codes only. Never forward TMS records, remarks or addresses.
  const status = String(ship.status || '').toUpperCase()
  const allowed = /^[A-Z_ -]{2,45}$/.test(status)
  const changes = Array.isArray(timeline)
    ? timeline.map((row) =>
        String(row.event || row.type || row.action || '')
          .toLowerCase()
          .replace(/[^a-z]/g, ''),
      )
    : null
  const matches = {
    reattempt: /reattempt|reschedul/,
    prepaid: /prepaid|paymentmode/,
    address_update: /address/,
    rto: /rto|returntosender/,
    opt_out: /optout/,
  }
  const action = c.outcome?.action || c.pending?.action || (c.stopped ? 'opt_out' : null)
  return {
    source: 'sandbox',
    status: allowed ? status : 'Unavailable',
    timelineSize: changes?.length ?? null,
    matchingEvents:
      changes && action ? changes.filter((t) => matches[action]?.test(t)).length : null,
  }
}
