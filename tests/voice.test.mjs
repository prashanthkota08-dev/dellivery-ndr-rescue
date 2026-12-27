import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'
import { demoEvent } from '../src/demo.mjs'
import { configureVoice } from '../telephony.mjs'

function desk(t, options = {}) {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const app = createApp(db, {}, () => assert.fail('unexpected external request'), options)
  const session = crypto.randomUUID()
  const api = async (path, data, status = 200, id = session) => {
    const r = await app.fetch(
      new Request('https://example.test/api/' + path, {
        method: data ? 'POST' : 'GET',
        body: data && JSON.stringify(data),
        headers: { 'content-type': 'application/json', 'x-desk-id': id },
      }),
    )
    const out = await r.json()
    assert.equal(r.status, status, JSON.stringify(out))
    return out
  }
  async function create(lang = 'en', scenario = 'voice') {
    const { id } = await api('ops/demo', { reason: 0, lang, scenario })
    return {
      id,
      press: (key, status) => api('chat/' + id + '/voice', { key }, status),
      read: () => api('ops/' + id),
      audit: () => api('ops/' + id + '/delivery'),
    }
  }
  return { app, api, db, create }
}
async function due(db, id, phase = 'both') {
  const c = await db.read(id)
  c.reminderAt = Date.now() - 9000
  c.reviewAt = Date.now() + (phase === 'both' ? -500 : 15000)
  if (c.voice) c.voice.at = c.reviewAt
  await db.save(c)
}

test('unattended sweep survives restart, audit cannot run a job, duplicate sweep is harmless', async (t) => {
  const { db, api, create } = desk(t, { waitUntil: () => {} })
  const { id, audit } = await create('en', 'normal')
  await due(db, id, 'first')
  assert.equal((await audit()).reminders, 0)
  const restart = createApp(db, {}, fetch, { waitUntil: () => {} })
  const sweep = () =>
    restart.fetch(
      new Request('https://example.test/api/jobs/reminders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    )
  await Promise.all([sweep(), sweep()])
  assert.ok((await api('jobs/reminders')).lastSweep)
  assert.equal((await audit()).reminders, 1)
  assert.equal((await audit()).source, 'sweep')
  assert.equal((await db.read(id)).messages.length, 2)
  await api('ops/' + id + '/delivery', null, 404, crypto.randomUUID())
})
for (const [lang, pattern, option] of [
  ['en', /Press/, '1'],
  ['hi', /टीम/, '2'],
  ['ta', /உதவி/, '9'],
  ['hinglish', /हेल्प/, '1'],
]) {
  test('one unattended ringing event and interactive keypad in ' + lang, async (t) => {
    const { app, db, create, api } = desk(t)
    const { id, press, read, audit } = await create(lang)
    await press('answer', 409)
    await due(db, id)
    await Promise.all([app.timers(), app.timers()])
    const proof = await audit()
    assert.equal(proof.reminders, 1)
    assert.equal(proof.source, 'background')
    assert.equal(proof.voice.status, 'ringing')
    assert.equal((await read()).history.filter((e) => e.label === 'Voice · ringing').length, 1)
    await press('1', 409)
    const view = await press('answer')
    assert.match(view.voice.script, pattern)
    assert.equal(view.voice.status, 'connected')
    const result = await press(option)
    assert.equal(result.state, { 1: 'active', 2: 'review', 9: 'opted_out' }[option])
    assert.equal(result.voice, undefined)
    await press(option, 409)
    const c = await read()
    assert.equal(c.outcome, null)
    if (option === '9') {
      const chat = await api('chat/' + id, { text: 'tomorrow please' })
      assert.deepEqual(chat.messages, [])
      assert.equal(c.trace.length, 1)
    } else assert.equal(c.trace, undefined)
  })
}
test('reply, takeover and STOP each disarm an unplaced call and suppress reminders', async (t) => {
  const { db, api, app, create } = desk(t)
  for (const reason of ['customer', 'takeover', 'STOP']) {
    const { id, read } = await create()
    if (reason === 'takeover') await api('ops/' + id, { command: 'takeover' })
    else await api('chat/' + id, { text: reason === 'STOP' ? 'STOP' : 'tomorrow afternoon' })
    await due(db, id)
    await app.timers()
    const c = await read()
    assert.equal(c.voice.status, 'cancelled')
    assert.equal(c.reminded, undefined)
  }
})
test('declined, expired and unanswered calls stay with the team without redial', async (t) => {
  const { db, app, create } = desk(t)
  for (const action of ['hangup', 'ringing', 'connected']) {
    const { id, read, press } = await create()
    await due(db, id)
    await app.timers()
    if (action === 'hangup') await press('hangup')
    else {
      if (action === 'connected') await press('answer')
      const c = await db.read(id)
      c.voice.expires = Date.now() - 100
      await db.save(c)
    }
    await app.timers()
    await app.timers()
    await press('answer', 409)
    const c = await read()
    assert.equal(c.state, 'review')
    assert.equal(c.voice.status, action === 'hangup' ? 'declined' : 'no_answer')
    assert.equal(c.history.filter((e) => e.label === 'Voice · ringing').length, 1)
  }
})
test('normal demo, eval and nonconsenting feed events cannot dial', async (t) => {
  const { db, create, app } = desk(t, {
    provider: { allowed: async () => true, dial: () => assert.fail() },
  })
  const { id } = await create('hi', 'normal')
  const c = await app.ingest(demoEvent(0, Date.now()), 'eval-only')
  for (const current of [id, c.id]) {
    await due(db, current)
    await app.timers()
    assert.equal((await db.read(current)).voice, undefined)
  }
  assert.equal(await configureVoice({}, db), null)
  await assert.rejects(configureVoice({ ENABLE_PHONE: '1' }, db), /Incomplete/)
})

const twilio = await import('twilio')
  .then((m) => m.default)
  .catch((e) => {
    if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e
  })
async function phonePilot(t, lost = false) {
  const { db } = desk(t)
  const e = demoEvent(0, Date.now())
  e.customer.phone = '+91' + '90000' + '00000'
  const env = {
    ENABLE_PHONE: '1',
    TMS_API_KEY: crypto.randomUUID(),
    OPS_TOKEN: crypto.randomUUID(),
    TWILIO_ACCOUNT_SID: 'AC' + '0'.repeat(32),
    TWILIO_AUTH_TOKEN: crypto.randomUUID(),
    VOICE_ORIGIN: 'https://example.test',
    VOICE_TO: e.customer.phone,
    VOICE_FROM: '+12025550121',
    VOICE_CONSENT_AWB: e.awb,
  }
  const sid = 'CA' + '0'.repeat(32)
  const requests = [],
    writes = [],
    hangups = []
  function calls(id) {
    return { update: async (p) => hangups.push([id, p.status]) }
  }
  calls.create = async (o) => {
    requests.push(o)
    if (lost) throw new Error('no receipt')
    return { sid }
  }
  const provider = await configureVoice(env, db, { calls })
  const app = createApp(
    db,
    env,
    async (url, opts) => {
      if (opts.method === 'POST') {
        writes.push(url)
        return Response.json({ ok: true })
      }
      return Response.json({ items: [e] })
    },
    { provider },
  )
  await app.poll()
  const row = await app.ingest(e, env.TMS_API_KEY)
  assert.equal(row.voice.status, 'planned')
  assert.equal(await provider.allowed({ ...row, awb: 'other' }), false)
  assert.equal(await provider.allowed({ ...row, contact: 'other' }), false)
  await due(db, row.id)
  await app.timers()
  const hook = async (phase, extra = {}, bad = false) => {
    const url = requests[0].url.replace(/answer$/, phase)
    const body = { AccountSid: env.TWILIO_ACCOUNT_SID, CallSid: sid, ...extra }
    const signature = twilio.getExpectedTwilioSignature(env.TWILIO_AUTH_TOKEN, url, body)
    return app.fetch(
      new Request(url, {
        method: 'POST',
        body: new URLSearchParams(body),
        headers: { 'x-twilio-signature': bad ? 'invalid' : signature },
      }),
    )
  }
  return { app, db, id: row.id, requests, writes, hangups, hook }
}
const sdk = { skip: !twilio && 'npm ci installs the optional phone SDK' }
test('official SDK validates signed keypad requests and a single opt-out write', sdk, async (t) => {
  const { app, db, id, requests, writes, hook } = await phonePilot(t)
  await app.timers()
  assert.equal(requests.length, 1)
  assert.equal((await hook('answer', {}, true)).status, 403)
  const prompt = await (await hook('answer')).text()
  assert.match(prompt, /<Gather/)
  assert.match(prompt, /Press 1/)
  assert.ok(!prompt.includes(requests[0].to))
  await hook('input', { Digits: '9', CallSid: 'other' })
  assert.equal(writes.length, 0)
  await hook('input', { Digits: '9' })
  await hook('input', { Digits: '9' })
  await hook('finished')
  assert.equal(writes.length, 1)
  assert.match(writes[0], /opt-out$/)
  assert.equal((await db.read(id)).stopped, true)
})
test('failure after phone submission leaves no redial, even after a rescan', sdk, async (t) => {
  const { app, db, id, requests } = await phonePilot(t, true)
  await app.poll()
  await app.timers()
  assert.equal(requests.length, 1)
  assert.equal((await db.read(id)).voice.status, 'unverified')
})
test('STOP during a connected phone call triggers immediate termination', sdk, async (t) => {
  const { app, db, id, hook, hangups } = await phonePilot(t)
  await hook('answer')
  await app.fetch(
    new Request('https://example.test/api/chat/' + id, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'STOP' }),
    }),
  )
  assert.equal((await db.read(id)).voice.status, 'cancelled')
  assert.equal(hangups[0][1], 'completed')
  assert.doesNotMatch(await (await hook('answer')).text(), /<Gather/)
})
