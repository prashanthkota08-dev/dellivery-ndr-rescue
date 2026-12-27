import { TMS, Failure, digest, sleep } from './tms.mjs'
import { start, receive, flush, tick, operator, event, deskProposal } from './agent.mjs'
import { seed, demoEvent } from './demo.mjs'
import { optOut, policy, customerText, digits } from './policy.mjs'
import { say } from './copy.mjs'
import { demoClient, receipt } from './receipts.mjs'
import { choices, dates } from './choices.mjs'
import { accepts } from './nlu.mjs'
import { advanceVoice, planVoice, voiceInput, voiceView } from './voice.mjs'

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
  incident,
  lateReply,
  scan,
  voice,
  reminderSource,
  reminderProcessedAt,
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
  incident,
  lateReply,
  scan,
  voice: voiceView({ voice }),
  reminderSource,
  reminderProcessedAt,
  proposal: offer?.fromDesk ? offer.action : null,
  allowed: policy(brand).actions.filter((a) => a !== 'prepaid' || mode === 'COD'),
  dates: dates(),
})

export function createApp(db, env, transport = fetch, options = {}) {
  const { provider, waitUntil } = options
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
    // Normalize domestic and +91 forms before deriving the suppression key.
    const raw = String(e.customer?.phone || '')
    const phone = digits(raw).replace(/\D/g, '')
    const contact = await db.identify(
      scope,
      /^(?:91|0)?\d{10}$/.test(phone) ? phone.slice(-10) : raw || e.awb,
    )
    const existing = await db.read(id)
    const optedOut = !!(e.opted_out || e.customer?.opted_out)
    if (optedOut) await db.put('stop:' + contact, 1)
    if (existing) {
      // A different shipment for the same recipient may have opted out since ingestion.
      if (optedOut && existing.contact !== contact) await db.put('stop:' + existing.contact, 1)
      if (!existing.stopped && (optedOut || (await db.get('stop:' + existing.contact)))) {
        return update(id, async (c) => c, scope)
      }
      return existing
    }
    if (await db.get('stop:' + contact)) e = { ...e, opted_out: true }
    const c = { ...start(e, id), key, scope, contact }
    const delay = demoScope && settings.voice ? 8000 : demoScope && settings.fast ? 15000 : db.delay
    c.reminderAt = c.created + delay
    c.reviewAt = c.reminderAt + delay
    if (c.state === 'waiting') c.queuedReminder = say(c, 'reminder')
    c.dropReceipt = !!(demoScope && settings.dropReceipt)
    if (demoScope && settings.voice && !key) planVoice(c, 'browser')
    if (settings.poll && live && key === live && provider && (await provider.allowed(c)))
      planVoice(c, 'phone')
    await db.save(c, true)
    // The short demo fits inside the host's post-response execution window.
    // Long pilot windows are processed by the durable queue and scheduled sweep.
    if (waitUntil && demoScope && (settings.fast || settings.voice))
      waitUntil(wake(c.id, settings.voice ? [c.reminderAt, c.reviewAt] : [c.reminderAt]))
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
          await ingest(e, live, null, { poll: true })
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
  async function update(id, fn, scope = null, source = 'interaction') {
    return db.locked(id, async () => {
      const { item: c, suppressed } = await db.readWithSuppression(id)
      if (!c || (scope && scope !== c.scope)) throw new Failure(404, 'unknown_conversation')
      if (!c.stopped && suppressed) {
        delete c.offer
        delete c.queuedReminder
        if (c.pending && c.pending.action !== 'opt_out') {
          c.unverified = c.pending
          delete c.pending
          event(c, 'Pending change held for verification · contact opted out')
        }
        c.stopped = true
        c.state = 'opted_out'
        event(c, 'Further contact suppressed')
      }
      const wasReminded = c.reminded
      const result = await fn(c)
      if (c.reminded && !wasReminded) c.reminderSource = source
      if (c.voice) await advanceVoice(c, db, provider, source === 'background')
      if (c.replied || c.stopped || c.state !== 'waiting') delete c.queuedReminder
      await db.save(c)
      return result
    })
  }
  async function readCurrent(id, scope) {
    const { item: row, suppressed } = await db.readWithSuppression(id)
    if (!row || (scope && scope !== row.scope)) throw new Failure(404, 'unknown_conversation')
    if (
      !row.stopped &&
      ((row.state === 'waiting' &&
        Date.now() >=
          (row.reminded
            ? row.reviewAt || row.reminded + db.delay
            : row.reminderAt || row.created + db.delay)) ||
        (row.voice?.expires && row.voice.expires <= Date.now()) ||
        suppressed)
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
  function chatView(c) {
    const now = Date.now()
    return {
      brand: c.brand,
      lang: c.lang,
      dates: dates(now),
      messages: c.messages,
      state: c.state,
      canDispute: !!c.resolved && !c.incident && !c.stopped,
      voice: voiceView(c, true),
      stopped: c.stopped,
      offerVersion: versionFor(c),
      choices: choices(c, now),
    }
  }
  async function inbound(id, text, scope, web) {
    return update(
      id,
      async (c) => {
        if (
          web &&
          !c.stopped &&
          !optOut(text) &&
          c.offer &&
          accepts(customerText(text), c.offer.action) &&
          web.offerVersion !== versionFor(c)
        ) {
          event(c, 'Stale confirmation blocked · new consent required')
          return { error: 'offer_changed' }
        }
        if (!optOut(text)) tick(c, Date.now(), db.delay)
        const n = c.messages.length
        if (optOut(text)) await db.put('stop:' + c.contact, 1)
        await receive(c, text, io(c))
        if (web?.includeView === true)
          return { messages: customerMessages(c, n), view: chatView(c) }
        return { messages: customerMessages(c, n) }
      },
      scope,
    )
  }
  async function wake(id, times) {
    for (const at of times) {
      await sleep(Math.max(0, at - Date.now()) + 60)
      await update(id, async (c) => tick(c, Date.now(), db.delay), null, 'background')
    }
  }
  async function timers(limit = 25, source = 'background') {
    const now = Date.now()
    const due = await db.due(now, limit, source === 'sweep')
    for (const row of due) {
      try {
        await update(
          row.id,
          async (c) => {
            if (c.pending?.retryAt && c.pending.retryAt <= now) {
              if (source !== 'sweep') await flush(c, io(c), now)
            } else tick(c, now, db.delay)
          },
          null,
          source,
        )
      } catch {
        // A busy or unreadable case must not starve the rest of the batch.
        console.warn('Due case deferred. Will retry on the next pass.')
      }
    }
    return due.length
  }
  async function chooseVoice(c, key) {
    voiceInput(c, key)
    if (key === '9') {
      await db.put('stop:' + c.contact, 1)
      await receive(c, 'STOP', io(c))
    }
  }
  async function callback(req, ref, phase) {
    return provider.callback(req, ref, phase, async (sid, key) => {
      const id = await db.get('voice:' + ref)
      if (!id) return null
      return update(id, async (c) => {
        const v = c.voice
        if (!v || v.channel !== 'phone' || v.ref !== ref || v.sid !== sid || c.stopped) return null
        // A signed opt-out from a connected call wins even if a turn raced it.
        if (key === '9') {
          v.expires = null
          v.status = 'opted_out'
          await db.put('stop:' + c.contact, 1)
          await receive(c, 'STOP', io(c))
          return null
        }
        if (!v.expires || v.expires <= Date.now() || c.replied || c.state !== 'review') return null
        if (key === 'answer' && v.status === 'connected') return { lang: c.lang }
        await chooseVoice(c, key)
        return { lang: c.lang }
      })
    })
  }
  async function route(req) {
    const url = new URL(req.url),
      path = url.pathname,
      post = req.method === 'POST'
    if (!['GET', 'POST'].includes(req.method)) throw new Failure(405, 'method')
    if (path === '/api/health') return json({ ok: true, eval: env.ENABLE_EVAL === '1' })
    const hook = path.match(/^\/api\/voice\/([a-f0-9-]{36})\/(answer|input|finished)$/)
    if (provider && hook) return callback(req, hook[1], hook[2])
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
    if (path === '/api/jobs/reminders' && post && waitUntil && !provider && !live) {
      // No recipient, clock, message, or shipment can be supplied by the caller.
      // This is the same due-only pass used by the public web inbox.
      const checked = await timers(6, 'sweep')
      await db.put('last-reminder-sweep', Date.now())
      return json({ ok: true, checked })
    }
    if (path === '/api/jobs/reminders' && !post && waitUntil)
      return json({ lastSweep: Number(await db.get('last-reminder-sweep')) || null })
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
    const call = path.match(/^\/api\/chat\/([a-f0-9]{64})\/voice$/)
    if (call && post) {
      const key = requireValue(body.key, 8)
      if (!['answer', 'hangup', '1', '2', '9'].includes(key)) throw new Failure(400, 'invalid_key')
      const view = await update(call[1], async (c) => {
        if (c.key || c.voice?.channel !== 'browser') throw new Failure(404, 'unknown_call')
        await chooseVoice(c, key)
        return chatView(c)
      })
      return json(view)
    }
    const chat = path.match(/^\/api\/chat\/([a-f0-9]{64}|demo-\d+)$/)
    if (chat) {
      const id = chat[1]
      if (post) {
        const result = await inbound(id, requireValue(body.text, 1500), null, body)
        return json(result, result.error ? 409 : 200)
      }
      return json(chatView(await readCurrent(id)))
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
    if (!sandbox && (path === '/api/ops' || path === '/api/ops/demo')) await seed(db, scope)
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
            voice: body.scenario === 'voice',
            dropReceipt: body.scenario === 'lost',
          })
        ).id,
      })
    }
    const audit = path.match(/^\/api\/ops\/([a-f0-9]{64})\/delivery$/)
    if (audit && !post) {
      // Deliberately avoid tick and list projections. This proves background work.
      const c = await db.read(audit[1])
      if (!c || c.scope !== scope) throw new Failure(404, 'unknown_conversation')
      return json({
        at: c.reminderAt,
        processedAt: c.reminderProcessedAt,
        source: c.reminderSource,
        reminders: c.history.filter((e) => e.label === 'One-time reminder').length,
        voice: voiceView(c),
        state: c.state,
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
              if (body.command === 'verify') {
                const r = await receipt(db, c, c.key ? client(c.key) : null)
                if (
                  c.outcome?.action === 'prepaid' &&
                  r.paymentMode === 'PREPAID' &&
                  c.mode !== 'PREPAID'
                ) {
                  c.mode = 'PREPAID'
                  event(c, 'TMS payment mode verified · prepaid')
                }
                if (r.terminal) recordScan(c, r.terminal, r.nextAttempt, 'sandbox')
                return r
              }
              if (body.command === 'simulate_scan') {
                if (sandbox || c.key || !c.scope.startsWith('demo:'))
                  throw new Failure(409, 'demo_only')
                if (
                  !c.outcome ||
                  c.incident ||
                  c.stopped ||
                  c.scan ||
                  !['delivered', 'rto'].includes(body.result) ||
                  (c.outcome.action === 'rto' && body.result !== 'rto')
                )
                  throw new Failure(409, 'invalid_scan')
                recordScan(c, body.result, c.outcome.action === 'reattempt', 'demo')
                return publicCase(c)
              }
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

function recordScan(c, result, nextAttempt, source) {
  if (c.scan?.result === result) return
  if (c.scan) throw new Failure(409, 'scan_conflict')
  const at = Date.now()
  c.scan = { result, nextAttempt, source, at }
  const label = source === 'demo' ? 'Simulated final scan' : 'TMS final status observed'
  event(c, label + (result === 'delivered' ? ' · delivered' : ' · returned to origin'), at)
}
