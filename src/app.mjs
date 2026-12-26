import { TMS, Failure, digest } from './tms.mjs'
import { start, receive, flush, tick, operator, event, deskProposal } from './agent.mjs'
import { seed, demoEvent } from './demo.mjs'
import { optOut, policy, customerText } from './policy.mjs'
import { demoClient, receipt } from './receipts.mjs'
import { choices, dates } from './choices.mjs'
import { confirmed } from './nlu.mjs'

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
  trace,
  reminderAt,
  reviewAt,
  reminded,
  dropReceipt,
  offer,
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
  trace,
  reminderAt,
  reviewAt,
  reminded,
  dropReceipt,
  proposal: offer?.fromDesk ? offer.action : null,
  allowed: policy(brand).actions.filter((a) => a !== 'prepaid' || mode === 'COD'),
  dates: dates(),
})

export function createApp(db, env, transport = fetch) {
  const live = env.TMS_API_KEY
  const scopeFor = (key) => (key ? digest(key) : 'demo')
  function client(key) {
    return new TMS(key, db, transport)
  }
  function io(c) {
    const t = c.key ? client(c.key) : demoClient(db, c)
    return {
      service: (pin) => t.service(pin),
      write: (...args) => t.write(...args),
      save: (x) => db.save(x),
    }
  }
  async function ingest(e, key, demoScope, settings = {}) {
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
    const delay = demoScope && settings.fast ? 15000 : db.delay
    c.reminderAt = c.created + delay
    c.reviewAt = c.reminderAt + delay
    c.dropReceipt = !!(demoScope && settings.dropReceipt)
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
  // Bound each visitor request to 10 conversations to fit the Worker query budget.
  // Save both positions so a failed import can resume without skipping a page.
  async function importBatch(key, scope) {
    const k = 'import:' + scope
    return db.locked(k, async () => {
      const { page, offset } = JSON.parse((await db.get(k)) || '{"page":1,"offset":0}')
      const { items, next } = await client(key).page(page)
      const batch = items.slice(offset, offset + 10)
      for (const e of batch) await ingest(e, key)
      const more = offset + batch.length < items.length
      const cursor = more ? { page, offset: offset + batch.length } : { page: next || 1, offset: 0 }
      await db.put(k, JSON.stringify(cursor))
      return { events: batch.length, more: more || !!next }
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
  async function readCurrent(id, scope) {
    const row = await db.read(id)
    if (!row || (scope && scope !== row.scope)) throw new Failure(404, 'unknown_conversation')
    if (
      !row.stopped &&
      ((row.state === 'waiting' &&
        Date.now() >=
          (row.reminded
            ? row.reviewAt || row.reminded + db.delay
            : row.reminderAt || row.created + db.delay)) ||
        (await db.get('stop:' + row.contact)))
    ) {
      return update(
        id,
        async (c) => {
          tick(c, Date.now(), db.delay)
          return c
        },
        scope,
      )
    }
    return row
  }
  // A web reply is tied to the exact question shown in that browser.
  // Eval stays text-only and processes each customer's turns in sequence.
  const versionFor = (c) => (c.offer ? c.offer.version || 'legacy-' + c.messages.length : null)
  async function inbound(id, text, scope, web) {
    return update(
      id,
      async (c) => {
        if (
          web &&
          !c.stopped &&
          !optOut(text) &&
          c.offer &&
          confirmed(customerText(text)) &&
          web.offerVersion !== versionFor(c)
        ) {
          event(c, 'Stale confirmation blocked · new consent required')
          return { error: 'offer_changed' }
        }
        if (!optOut(text)) tick(c, Date.now(), db.delay)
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
      if (post) {
        const result = await inbound(id, requireValue(body.text, 1500), null, body)
        return json(result, result.error ? 409 : 200)
      }
      const c = await readCurrent(id)
      const now = Date.now()
      return json({
        brand: c.brand,
        lang: c.lang,
        dates: dates(now),
        messages: c.messages,
        state: c.state,
        stopped: c.stopped,
        offerVersion: versionFor(c),
        choices: choices(c, now),
      })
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
      if (visitor) return json(await importBatch(visitor, scope))
      if (!live) throw new Failure(409, 'demo_mode')
      return json({ events: await poll() })
    }
    if (path === '/api/ops/demo' && post && !sandbox) {
      const i = Number(body.reason)
      if (!Number.isInteger(i) || i < 0 || i > 4) throw new Failure(400, 'invalid_reason')
      const e = demoEvent(i, Date.now())
      e.awb = 'DLV' + Date.now().toString().slice(-10)
      e.ndr_id = crypto.randomUUID()
      if (['en', 'hi', 'ta', 'hinglish'].includes(body.lang))
        e.customer.preferred_language = body.lang
      if (['boAt', 'Wakefit', 'COD Demo', 'Mamaearth'].includes(body.brand)) e.brand = body.brand
      return json({
        id: (
          await ingest(e, null, scope, {
            fast: body.scenario === 'quiet',
            dropReceipt: body.scenario === 'lost',
          })
        ).id,
      })
    }
    const ops = path.match(/^\/api\/ops\/([\w-]+)$/)
    if (ops) {
      const id = ops[1]
      if (post)
        return json(
          await update(
            id,
            async (c) => {
              tick(c, Date.now(), db.delay)
              if (body.command === 'verify') return receipt(db, c, c.key ? client(c.key) : null)
              if (body.command === 'propose') await deskProposal(c, body, io(c))
              else
                operator(c, body.command, body.command === 'reply' ? requireValue(body.text) : '')
              return publicCase(c)
            },
            scope,
          ),
        )
      const c = await readCurrent(id, scope)
      const result = publicCase(c)
      if (!c.key && c.trace?.length) result.receipt = await receipt(db, c)
      return json(result)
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
