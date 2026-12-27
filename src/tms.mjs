export class Failure extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export async function digest(s) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(bytes)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

export const endpoints = {
  reattempt: 'reattempt',
  address_update: 'address',
  prepaid: 'payment-mode',
  rto: 'rto',
  opt_out: 'opt-out',
}
export const origin = 'https://d2fx6o52qv8n2b.cloudfront.net/v1'

// All instances sharing the database use the same sliding minute per tenant.
export class TMS {
  constructor(key, store, transport = fetch, wait = sleep) {
    this.key = key
    this.scope = digest(key)
    this.db = store
    // Some Worker runtimes require the native fetch receiver to be globalThis.
    // Never invoke an unbound native fetch as a method of the TMS client.
    this.transport = transport.bind(globalThis)
    this.wait = wait
  }
  async request(path, body, idempotency, observe = () => {}) {
    const headers = { Authorization: 'Bearer ' + this.key, Accept: 'application/json' }
    if (body) {
      if (!idempotency) throw new Error('Missing write identity')
      headers['Idempotency-Key'] = idempotency
      headers['Content-Type'] = 'application/json'
    }
    for (let i = 0; i < 5; i++) {
      await this.db.permit(await this.scope)
      let retry = 0
      let failure = 'tms_unavailable'
      let status
      try {
        const r = await this.transport(origin + path, {
          method: body ? 'POST' : 'GET',
          headers,
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(7500),
          redirect: 'error',
        })
        status = r.status
        if (r.ok) {
          const result = r.status === 204 ? {} : await r.json()
          if (
            body &&
            (result?.accepted === false || result?.ok === false || result?.success === false)
          ) {
            observe('Update rejected')
            throw new Failure(422, 'tms_rejected')
          }
          observe('HTTP ' + status)
          return result
        }
        if (r.status < 500 && ![408, 429].includes(r.status)) {
          observe('HTTP ' + status)
          throw new Failure(r.status, 'tms_' + r.status)
        }
        const hint = r.headers.get('retry-after')
        if (hint)
          retry = Number.isFinite(+hint) ? 1000 * Number(hint) : Date.parse(hint) - Date.now()
      } catch (e) {
        if (e instanceof Failure) throw e
        // Preserve failure class for diagnostics without logging headers, URLs or content.
        failure =
          e.name === 'TimeoutError'
            ? 'tms_timeout'
            : e.name === 'SyntaxError'
              ? 'tms_bad_response'
              : 'tms_connection_failed'
      }
      observe(status ? 'HTTP ' + status : failure === 'tms_timeout' ? 'Timed out' : 'No receipt')
      if (i === 4 || retry > 65000) throw new Failure(503, failure)
      await this.wait(Math.max(retry || 0, 240 * 2 ** i + Math.random() * 180))
    }
  }
  async page(page = 1, awb = '') {
    const data = await this.request(
      '/ndr?status=open&page=' +
        page +
        '&per_page=50' +
        (awb ? '&awb=' + encodeURIComponent(awb) : ''),
    )
    const items = data.items ?? data.data ?? data.events ?? data.ndrs ?? data
    if (!Array.isArray(items)) throw new Failure(502, 'bad_feed')
    return { items, next: data.next_page ?? data.pagination?.next_page ?? null }
  }
  async *pages(start = 1) {
    const seen = new Set()
    for (let n = start; n; ) {
      if (seen.has(String(n))) throw new Failure(502, 'repeated_cursor')
      seen.add(String(n))
      const page = await this.page(n)
      yield page
      n = page.next
    }
  }
  async find(awb) {
    const { items } = await this.page(1, awb)
    const event = items.find((e) => e.awb === awb)
    if (!event) throw new Failure(404, 'no_open_ndr')
    return event
  }
  shipment(awb) {
    return this.request('/shipments/' + encodeURIComponent(awb))
  }
  async service(pin) {
    if (!/^[1-9]\d{5}$/.test(pin)) return false
    try {
      const p = await this.request('/pincodes/' + pin)
      return (p.serviceable ?? p.data?.serviceable ?? p.is_serviceable) === true
    } catch (e) {
      if ([400, 404, 422].includes(e.status)) return false
      throw e
    }
  }
  async writeKey(c, action) {
    // A single NDR can only end once. Key does not depend on message id, retry or process.
    return digest([await this.scope, c.awb, c.ndr, action].join('/'))
  }
  async write(c, action, payload) {
    const id = await this.writeKey(c, action)
    const record = (status) => {
      const trace = (c.trace ??= [])
      trace.push({ action, ref: id.slice(0, 12), status, at: Date.now() })
      if (trace.length > 40) trace.shift()
    }
    return this.request(
      '/shipments/' + encodeURIComponent(c.awb) + '/' + endpoints[action],
      payload,
      id,
      record,
    )
  }
}
