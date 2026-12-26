import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { localStore } from '../src/local.mjs'
import { demoEvent, simulator } from '../src/demo.mjs'
import { receive, start } from '../src/agent.mjs'
import { choices, dates } from '../src/choices.mjs'
import { ist } from '../src/schedule.mjs'

async function setup(t, options = {}) {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const app = createApp(db, { ENABLE_EVAL: '1' }, () => assert.fail('No network in simulation'))
  const desk = crypto.randomUUID()
  async function api(path, body, status = 200, session = desk) {
    const res = await app.fetch(
      new Request('https://app/api/' + path, {
        headers: { 'content-type': 'application/json', 'x-desk-id': session },
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      }),
    )
    assert.equal(res.status, status)
    return res.json()
  }
  const { id } = await api('ops/demo', { reason: 0, ...options })
  const chat = async (text) =>
    api('chat/' + id, text ? { text, offerVersion: (await api('chat/' + id)).offerVersion } : null)
  const ops = (command, fields = {}, status = 200) =>
    api('ops/' + id, command ? { command, ...fields } : null, status)
  return { app, db, id, api, chat, ops }
}
test('each displayed date and localised slot works across a week spanning New Year', async () => {
  let accepted = 0
  const base = Date.parse('2026-12-28T01:00Z')
  for (let day = 0; day < 7; day++) {
    const clock = base + day * 86400000
    const allowed = dates(clock)
    for (let offset = 0; offset <= 3; offset++) {
      const date = ist(clock, offset)
      const sunday = new Date(date + 'T00:00Z').getUTCDay() === 0
      assert.equal(allowed.includes(date), !sunday)
      if (sunday) continue
      for (const lang of ['en', 'hi', 'hinglish', 'ta']) {
        const e = demoEvent(0, clock)
        e.customer.preferred_language = lang
        for (const [i, name] of ['morning', 'afternoon', 'evening'].entries()) {
          const c = start(e, 'matrix', clock)
          const text = date + ' ' + choices(c, clock)[i].slot
          await receive(c, text, simulator, clock)
          assert.equal(c.outcome, null)
          assert.equal(c.offer.payload.date, date)
          assert.equal(c.offer.payload.slot, name)
          await receive(c, choices(c, clock)[0].text, simulator, clock)
          assert.equal(c.outcome.payload.slot, name)
          assert.equal(c.outcome.payload.date, date)
          assert.equal(c.lang, lang)
          accepted++
        }
      }
    }
  }
  assert.equal(accepted, 288)
})
test('losing a successful response retries once with the same reference and one durable change', async (t) => {
  const { chat, ops } = await setup(t, { scenario: 'lost', lang: 'ta' })
  const initial = await chat()
  assert.ok(initial.choices.some((c) => c.text.includes('காலை')))
  await chat(initial.choices.at(-1).text)
  const yes = (await chat()).choices[0].text
  await chat(yes)
  await chat(yes)
  const c = await ops()
  assert.equal(c.outcome.payload.slot, 'evening')
  assert.deepEqual(
    c.trace.map((a) => a.status),
    ['No receipt', 'HTTP 200'],
  )
  assert.equal(c.trace[0].ref, c.trace[1].ref)
  assert.deepEqual(c.receipt, { source: 'simulation', effects: 1, actions: ['reattempt'] })
  assert.equal((await chat()).trace, undefined)
  assert.equal((await chat()).choices.length, 0)
})
test('handoff supports explicit consent, a correction invalidates the previous question', async (t) => {
  const { ops, chat } = await setup(t)
  const proposal = { action: 'reattempt', date: dates().at(-1), slot: 'morning' }
  await ops('propose', proposal, 409)
  await ops('takeover')
  await ops('propose', { ...proposal, slot: 'midnight' }, 422)
  await ops('propose', proposal)
  assert.equal((await ops('verify')).effects, 0)
  await chat('No, evening')
  await chat('yes')
  assert.equal((await ops()).proposal, null)
  assert.equal((await ops('verify')).effects, 0)
  await ops('propose', { ...proposal, slot: 'evening' })
  await chat('yes please')
  assert.equal((await ops()).outcome.payload.slot, 'evening')
  assert.equal((await ops('verify')).effects, 1)
})
test('a delayed yes from an old browser tab cannot confirm a different proposal', async (t) => {
  const { chat, api, ops, id } = await setup(t)
  const first = (await chat()).choices[0]
  await chat(first.text)
  const previous = await chat()
  await ops('takeover')
  await ops('propose', { action: 'rto' })
  const newer = await chat()
  assert.notEqual(previous.offerVersion, newer.offerVersion)
  for (const offerVersion of [previous.offerVersion, null, undefined]) {
    const res = await api('chat/' + id, { text: 'yes', offerVersion }, 409)
    assert.equal(res.error, 'offer_changed')
  }
  assert.equal((await ops('verify')).effects, 0)
  assert.equal((await ops()).proposal, 'rto')
  await api('chat/' + id, { text: 'STOP', offerVersion: previous.offerVersion })
  assert.deepEqual((await ops('verify')).actions, ['opt_out'])
})
test('operator PIN, brand rules, STOP and desk boundaries all gate changes', async (t) => {
  const { id, api, ops, chat } = await setup(t, { reason: 1, brand: 'COD Demo' })
  await ops('takeover')
  await api('ops/' + id, { command: 'propose', action: 'rto' }, 404, crypto.randomUUID())
  await ops('propose', { action: 'prepaid' }, 422)
  const fix = {
    action: 'address_update',
    line1: 'Flat 4, ABC Road',
    landmark: 'Bank',
    pincode: '999999',
  }
  await ops('propose', fix, 422)
  await ops('propose', { ...fix, pincode: '110016' })
  await chat('STOP')
  await chat('yes')
  assert.deepEqual((await ops('verify')).actions, ['opt_out'])
  assert.equal((await ops()).state, 'opted_out')
})
test('pull inbox exposes one reminder and review even after a long idle interval', async (t) => {
  const { id, db, app, chat, ops } = await setup(t, { scenario: 'quiet' })
  const c = await db.read(id)
  assert.equal(c.reviewAt - c.created, 30000)
  c.created -= 60000
  c.reminderAt -= 60000
  c.reviewAt -= 60000
  await db.save(c)
  assert.equal((await chat()).state, 'review')
  await app.timers()
  assert.equal((await chat()).messages.length, 2)
  assert.deepEqual(
    (await ops()).history.slice(-3).map((h) => h.at),
    [c.reminderAt, c.reminderAt, c.reviewAt],
  )
  await chat('tomorrow morning')
  assert.equal((await ops()).state, 'review')
})
test('all four languages have actionable options, including Sunday rollover and confirmation', async () => {
  const now = Date.parse('2026-12-26T03:00Z')
  for (const lang of ['en', 'ta', 'hi', 'hinglish'])
    for (const reason of [0, 2, 4]) {
      const event = demoEvent(reason, now)
      event.customer.preferred_language = lang
      const c = start(event, 'test', now)
      await receive(c, choices(c, now)[0].text, simulator, now)
      assert.equal(c.offer?.action, { 0: 'reattempt', 2: 'prepaid', 4: 'rto' }[reason])
      if (!reason) assert.equal(c.offer.payload.date, '2026-12-28')
      await receive(c, choices(c, now)[0].text, simulator, now)
      assert.ok(c.outcome)
      assert.equal(c.lang, lang)
    }
})

test('public desk imports in bounded batches, resumes a cursor, and deduplicates rescans', async (t) => {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const app = createApp(db, { ENABLE_EVAL: '1' }, async (url, req) => {
    assert.equal(req.headers.Authorization, 'Bearer tenant-A')
    assert.equal(req.method, 'GET')
    const page = Number(new URL(url).searchParams.get('page'))
    return Response.json({
      items: Array.from({ length: page === 1 ? 13 : 2 }, (_, i) =>
        demoEvent((page - 1) * 13 + i, Date.now()),
      ),
      next_page: page === 1 ? 2 : null,
    })
  })
  const api = async (path, key = 'tenant-A') => {
    const r = await app.fetch(
      new Request('https://desk/api/ops' + path, {
        headers: {
          'x-desk-id': 'd'.repeat(32),
          'x-tms-key': key,
          'content-type': 'application/json',
        },
        method: path ? 'POST' : 'GET',
        body: path ? '{}' : undefined,
      }),
    )
    assert.equal(r.status, 200)
    return r.json()
  }
  for (const events of [10, 3, 2, 10]) assert.equal((await api('/poll')).events, events)
  const { rows } = await api('')
  assert.equal(rows.length, 15)
  assert.ok(rows.every((r) => r.outbound === 1 && r.firstContactMs >= 240000))
  assert.equal((await api('', 'tenant-B')).rows.length, 0)
})
test('a pause withdraws consent and an incomplete house number cannot become the full address', async () => {
  const now = Date.parse('2026-12-14T04:00Z')
  for (const input of [
    ['tomorrow evening', 'wait a minute', 'yes'],
    ['5, near the library, PIN 110016', 'yes'],
  ]) {
    const c = start(demoEvent(0, now), 't', now)
    for (const text of input) await receive(c, text, simulator, now)
    assert.equal(c.outcome, null)
  }
})
