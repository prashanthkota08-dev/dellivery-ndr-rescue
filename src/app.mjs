import { TMS, Failure, digest } from './tms.mjs'
import { start, receive, flush, tick, operator, event } from './agent.mjs'
import { seed, simulator, demoEvent } from './demo.mjs'
import { optOut } from './policy.mjs'

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const requireValue = (v, max = 512) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Failure(400, 'invalid_input')
  return v.trim()
}
const customerMessages = (c, from = 0) =>
  c.messages
    .slice(from)
    .filter((m) => m.role !== 'customer')
    .map(({ text }) => ({ text }))
const publicCase = ({
  id,
  awb,
  brand,
  name,
  city,
  reason,
  lang,
  amount,
  attempt,
  mode,
  history,
  messages,
  state,
  stopped,
  outcome,
  pending,
  created,
}) => ({
  id,
  awb,
  brand,
  name,
  city,
  reason,
  lang,
  amount,
  attempt,
  mode,
  history,
  messages,
  state,
  stopped,
  outcome,
  unverified: !!pending,
  created,
})

export function createApp(db, env, transport = fetch) {
  const live = env.TMS_API_KEY
  const scopeFor = (key) => (key ? digest(key) : 'demo')
  function client(key) {
    return new TMS(key, db, transport)
  }
  function io(c) {
    const t = c.key ? client(c.key) : simulator
    return {
      service: (pin) => t.service(pin),
      write: (...args) => t.write(...args),
      save: (x) => db.save(x),
    }
  }
  async function ingest(e, key, demoScope) {
    if (!e?.awb || !e.ndr_id) throw new Failure(502, 'invalid_event')
    const scope = demoScope || (await scopeFor(key))
    const id = await db.identify(scope, e.awb, e.ndr_id)
    const contact = await db.identify(scope, e.customer?.phone || e.awb)
    const existing = await db.read(id)
    if (existing) {
      // A different shipment for the same recipient may have opted out since ingestion.
      if (!existing.stopped && (await db.get('stop:' + existing.contact))) {
        return update(id, async (c) => c, scope)
      }
      return existing
    }
    if (await db.get('stop:' + contact)) e = { ...e, opted_out: true }
    const c = { ...start(e, id), key, scope, contact }
    await db.save(c, true)
    return c
  }
  async function poll(pages = 1) {
    if (!live) return 0
    const scope = await scopeFor(live),
      k = 'cursor:' + scope
    return db.locked(k, async () => {
      let total = 0,
        n = 0
      for await (const page of client(live).pages(Number(await db.get(k)) || 1)) {
        for (const e of page.items) {
          await ingest(e, live)
          total++
        }
        await db.put(k, page.next || 1)
        if (++n >= pages) break
      }
      return total
    })
  }
  async function update(id, fn, scope = null) {
    return db.locked(id, async () => {
      const c = await db.read(id)
      if (!c || (scope && scope !== c.scope)) throw new Failure(404, 'unknown_conversation')
      if (!c.stopped && (await db.get('stop:' + c.contact))) {
        c.stopped = true
        c.state = 'opted_out'
        event(c, 'Further contact suppressed')
      }
      const result = await fn(c)
      await db.save(c)
      return result
    })
  }
  async function inbound(id, text, scope) {
    return update(
      id,
      async (c) => {
        const n = c.messages.length
        if (optOut(text)) await db.put('stop:' + c.contact, 1)
        await receive(c, text, io(c))
        return { messages: customerMessages(c, n) }
      },
      scope,
    )
  }
  async function timers() {
    const now = Date.now()
    const due = await db.due(now)
    for (const row of due) {
      await update(row.id, async (c) => {
        if (c.pending?.retryAt && c.pending.retryAt <= now) await flush(c, io(c), now)
        else tick(c, now, db.delay)
      })
    }
    return due.length
  }
  async function route(req) {
    const url = new URL(req.url),
      path = url.pathname,
      post = req.method === 'POST'
    if (!['GET', 'POST'].includes(req.method)) throw new Failure(405, 'method')
    if (path === '/api/health') return json({ ok: true, eval: env.ENABLE_EVAL === '1' })
    let body = {}
    if (post) {
      if (!req.headers.get('content-type')?.includes('application/json'))
        throw new Failure(415, 'json_required')
      if (Number(req.headers.get('content-length')) > 8192) throw new Failure(413, 'too_large')
      try {
        body = await req.json()
      } catch {
        throw new Failure(400, 'invalid_json')
      }
      if (!body || typeof body !== 'object') throw new Failure(400, 'invalid_input')
    }
    if (path.startsWith('/api/eval/')) {
      if (env.ENABLE_EVAL !== '1' || !post) throw new Failure(404, 'disabled')
      if (path === '/api/eval/conversations') {
        const key = requireValue(body.tms_api_key),
          awb = requireValue(body.awb, 100)
        if (!/^[A-Za-z0-9_-]+$/.test(awb) || /[\r\n]/.test(key))
          throw new Failure(400, 'invalid_input')
        const e = await client(key).find(awb)
        const c = await ingest(e, key)
        return json({
          conversation_id: c.id,
          messages: c.stopped ? [] : customerMessages(c, 0).slice(0, 1),
        })
      }
      const m = path.match(/^\/api\/eval\/conversations\/([a-f0-9]{64})\/messages$/)
      if (m) return json(await inbound(m[1], requireValue(body.text, 1500)))
      throw new Failure(404, 'unknown_route')
    }
    const chat = path.match(/^\/api\/chat\/([a-f0-9]{64}|demo-\d+)$/)
    if (chat) {
      const id = chat[1]
      if (post) return json(await inbound(id, requireValue(body.text, 1500)))
      const c = await db.read(id)
      if (!c) throw new Failure(404, 'unknown_conversation')
      return json({ brand: c.brand, messages: c.messages, state: c.state, stopped: c.stopped })
    }
    if (env.OPS_TOKEN && req.headers.get('authorization') !== 'Bearer ' + env.OPS_TOKEN)
      throw new Failure(401, 'operator_required')
    if (live && !env.OPS_TOKEN) throw new Failure(503, 'configure_ops_token')
    const session = req.headers.get('x-desk-id') || ''
    if (!live && !/^[a-zA-Z0-9-]{32,64}$/.test(session)) throw new Failure(400, 'missing_desk')
    // A visitor can inspect only the sandbox whose key they already possess.
    const visitor = !live && env.ENABLE_EVAL === '1' ? req.headers.get('x-tms-key') : null
    if (visitor && visitor.length > 512) throw new Failure(400, 'invalid_key')
    const sandbox = live || visitor
    const scope = sandbox ? await scopeFor(sandbox) : 'demo:' + (await db.identify(session))
    if (!sandbox) await seed(db, scope)
    if (path === '/api/ops' && !post) {
      const rows = await db.list(scope)
      return json({
        rows,
        demo: !sandbox,
        visitor: !!visitor,
        canConnect: !live && env.ENABLE_EVAL === '1',
        delay: db.delay,
      })
    }
    if (path === '/api/ops/poll' && post) {
      if (!live) throw new Failure(409, 'demo_mode')
      return json({ events: await poll() })
    }
    if (path === '/api/ops/demo' && post && !sandbox) {
      const i = Number(body.reason)
      if (!Number.isInteger(i) || i < 0 || i > 4) throw new Failure(400, 'invalid_reason')
      const e = demoEvent(i, Date.now())
      e.awb = 'DLV' + Date.now().toString().slice(-10)
      e.ndr_id = crypto.randomUUID()
      return json({ id: (await ingest(e, null, scope)).id })
    }
    const ops = path.match(/^\/api\/ops\/([\w-]+)$/)
    if (ops) {
      const id = ops[1]
      if (post)
        return json(
          await update(
            id,
            async (c) => {
              operator(c, body.command, body.command === 'reply' ? requireValue(body.text) : '')
              return publicCase(c)
            },
            scope,
          ),
        )
      const c = await db.read(id)
      if (!c || c.scope !== scope) throw new Failure(404, 'unknown_conversation')
      return json(publicCase(c))
    }
    throw new Failure(404, 'not_found')
  }
  return {
    ingest,
    poll,
    timers,
    async fetch(req) {
      try {
        return await route(req)
      } catch (e) {
        return e instanceof Failure
          ? json({ error: e.code }, e.status)
          : json({ error: 'internal' }, 500)
      }
    },
  }
}
