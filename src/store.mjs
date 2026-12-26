import { digest, sleep, Failure } from './tms.mjs'

const enc = new TextEncoder(),
  dec = new TextDecoder()
const b64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const bytes = (text) => Uint8Array.from(atob(text), (x) => x.charCodeAt(0))

// Sensitive conversation content and tenant credentials are encrypted together.
// List rows contain only operational fields. Phone numbers are never persisted.
export class Store {
  constructor(sql, secret, delay = 3600000) {
    if (!secret || secret.length < 32) throw new Error('STORAGE_SECRET must be set')
    this.sql = sql
    this.delay = delay
    this.key = crypto.subtle
      .digest('SHA-256', enc.encode(secret))
      .then((k) => crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']))
    this.identify = (...parts) => digest(JSON.stringify([secret, ...parts]))
  }
  async seal(data, id) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const result = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(id) },
      await this.key,
      enc.encode(JSON.stringify(data)),
    )
    return b64(iv) + '.' + b64(new Uint8Array(result))
  }
  async open(body, id) {
    const [iv, d] = body.split('.')
    return JSON.parse(
      dec.decode(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: bytes(iv), additionalData: enc.encode(id) },
          await this.key,
          bytes(d),
        ),
      ),
    )
  }
  async get(k) {
    return (await this.sql('SELECT v FROM kv WHERE k=?', k))[0]?.v
  }
  async put(k, v) {
    await this.sql('INSERT OR REPLACE INTO kv VALUES(?,?)', k, String(v))
  }
  async locked(k, fn) {
    const token = Date.now() + 360000 + ':' + crypto.randomUUID(),
      lock = 'lock:' + k
    for (let i = 0; i < 100; i++) {
      const taken = await this.sql(
        'INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE CAST(v AS INTEGER) < ? RETURNING k',
        lock,
        token,
        Date.now(),
      )
      if (taken.length) {
        try {
          return await fn()
        } finally {
          await this.sql('DELETE FROM kv WHERE k=? AND v=?', lock, token)
        }
      }
      await sleep(100)
    }
    throw new Failure(409, 'busy_retry')
  }
  async permit(scope) {
    // Compare-and-swap prevents concurrent Workers from spending the same slot.
    const k = 'rate:' + scope
    for (;;) {
      const before = await this.get(k),
        now = Date.now()
      const uses = JSON.parse(before || '[]').filter((t) => t > now - 60000)
      if (uses.length >= 30) {
        await sleep(uses[0] + 60010 - now)
        continue
      }
      const result = await this.sql(
        'INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE v=? RETURNING k',
        k,
        JSON.stringify([...uses, now]),
        before || '',
      )
      if (result.length) return
    }
  }
  async read(id) {
    const row = (await this.sql('SELECT body FROM cases WHERE id=?', id))[0]
    if (!row) return null
    return this.open(row.body, id)
  }
  async save(c, insert = false) {
    const {
      id,
      scope,
      contact,
      awb,
      brand,
      city,
      reason,
      lang,
      state,
      updated,
      created,
      resolved,
      amount,
    } = c
    const summary = {
      id,
      awb,
      brand,
      city,
      reason,
      lang,
      state,
      created,
      updated,
      resolved,
      amount,
      reviewAt: c.reviewAt,
      firstContactMs:
        c.failedAt && c.messages[0]?.role === 'agent' && created >= c.failedAt
          ? created - c.failedAt
          : null,
      replied: !!c.replied,
      pending: !!c.pending,
      retried: !!c.trace?.some((a, i, all) => all.findIndex((b) => b.ref === a.ref) < i),
      confirmed: !!c.outcome || c.history.some((h) => h.label.startsWith('Customer confirmed')),
      name: scope.startsWith('demo:')
        ? c.name
        : c.name
            .split(' ')
            .map((w) => w[0])
            .join('') + ' •••',
      action: c.outcome?.action,
      contacted: c.messages.some((m) => m.role === 'agent'),
      outbound: c.messages.filter((m) => m.role !== 'customer').length,
      review: c.history.some((h) => /review|desk|took over/i.test(h.label)),
    }
    const due = c.pending
      ? c.pending.retryAt
      : c.state === 'waiting' && !c.stopped
        ? c.reminded
          ? c.reviewAt || c.reminded + this.delay
          : c.reminderAt || c.created + this.delay
        : null
    const verb = insert ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE'
    await this.sql(
      verb + ' INTO cases(id,scope,contact,summary,body,updated,due) VALUES(?,?,?,?,?,?,?)',
      id,
      scope,
      contact,
      JSON.stringify(summary),
      await this.seal(c, id),
      updated,
      due,
    )
  }
  async list(scope) {
    return (await this.sql('SELECT summary FROM cases WHERE scope=? ORDER BY updated DESC', scope))
      .map((r) => {
        const row = JSON.parse(r.summary)
        // A legacy confirmed result is evidence of both a reply and consent.
        row.replied ??= !!row.resolved
        row.confirmed ??= !!row.resolved
        if (row.state === 'waiting' && row.reviewAt <= Date.now()) {
          row.state = 'review'
          row.review = true
          row.updated = row.reviewAt
        }
        return row
      })
      .sort((a, b) => b.updated - a.updated)
  }
  async due(now, limit = 25) {
    return this.sql('SELECT id FROM cases WHERE due<=? ORDER BY due LIMIT ?', now, limit)
  }
}
