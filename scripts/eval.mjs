import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { receive, start, tick } from '../src/agent.mjs'
import assert from 'node:assert/strict'

const root = process.argv[2] || process.env.PILOT_DIR || '.'
const load = (file) =>
  readFileSync(join(root, file + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l))
const data = load('sample_conversations')
const shipments = load('ndr_events')
const monday = Date.parse('2026-12-14T04:00Z')
const results = {},
  languages = {},
  fail = []
let outbound = 0,
  rescued = 0,
  escalated = 0
async function replay(row, clock, turns) {
  const e =
    shipments.find((x) => x.address.city === row.city && x.reason_code === row.reason_code) ||
    shipments[0]
  const c = start(
    {
      ...e,
      reason_code: row.reason_code,
      brand: row.brand,
      customer: { preferred_language: row.language },
      address: { city: row.city },
    },
    row.conversation_id,
    clock,
  )
  const writes = []
  const io = {
    save: async () => {},
    service: async (pin) => /^[1-9]\d{5}$/.test(pin),
    write: async (c, action, payload) => writes.push({ action, payload }),
  }
  for (const [i, t] of turns.entries()) await receive(c, t, io, clock + 1000 * (i + 1))
  for (const h of [1, 2, 3]) tick(c, clock + 3600000 * h)
  return { c, writes }
}

// Compute the expected date independently of the application's day parser.
function expectedDate(clock, offset) {
  const d = new Date(clock + (5 * 60 + 30) * 60000 + offset * 86400000)
  return d.getUTCDay() === 0 ? null : d.toISOString().slice(0, 10)
}

for (const row of data) {
  const { c, writes } = await replay(row, monday, row.customer_turns)
  // Gold is read only after the run. Include field-level, no-write and timer checks.
  const g = row.gold,
    actual = writes[0]?.action || c.intent
  let ok =
    g.action === actual &&
    writes.length ===
      (['prepaid', 'rto', 'reattempt', 'address_update', 'opt_out'].includes(g.action) ? 1 : 0)
  const body = writes[0]?.payload || {}
  if (g.action === 'address_update')
    ok &&=
      body.pincode === g.pincode &&
      body.line1 === g.line1 &&
      body.landmark === g.landmark &&
      body.city === row.city &&
      (!g.must_reject_pincode || c.history.some((e) => e.label === 'PIN rejected'))
  if (g.action === 'reattempt')
    ok &&= body.slot === g.slot && body.date === expectedDate(monday, g.day_offset)
  if (g.action === 'no_reply') ok &&= c.state === 'review' && c.messages.length === 2
  if (g.action === 'close_politely') ok &&= c.state === 'closed'
  if (g.action === 'opt_out') ok &&= c.stopped
  if (g.action === 'prepaid') ok &&= body.mode === 'prepaid'
  const stat = (results[g.action] ??= { pass: 0, total: 0 })
  const group = (languages[row.language] ??= { pass: 0, total: 0, unexpectedWrites: 0 })
  group.total++
  if (ok) group.pass++
  if (writes.some((w) => w.action !== g.action) || writes.length > 1) group.unexpectedWrites++
  stat.total++
  if (ok) stat.pass++
  else fail.push([c.id, g.action, actual || c.state, c.lang])
  rescued += Number(c.state === 'rescued')
  escalated += Number(c.state === 'review')
  outbound += c.messages.filter((m) => m.role !== 'customer').length
}
const cost =
  outbound * Number(process.env.MESSAGE_INR || 0.35) +
  escalated * Number(process.env.REVIEW_INR || 8)
console.table(results)
console.table(languages)
console.log({
  shipments: shipments.length,
  passed: data.length - fail.length,
  total: data.length,
  accuracy: ((1 - fail.length / data.length) * 100).toFixed(2) + '%',
  rescued,
  outbound,
  escalated,
  estimatedINRPerRescue: (cost / rescued).toFixed(2),
})
if (fail.length) {
  console.table(fail.slice(0, 25))
  process.exitCode = 1
}

// Keep derived checks separate from the original sample score. These are
// variants of known cases, not fresh conversations or independent labels.
if (process.argv.includes('--matrix')) {
  const summary = {
    allowedBookings: 0,
    blockedSundays: 0,
    missingConsent: 0,
    declined: 0,
    stopped: 0,
    repeated: 0,
  }
  const no = { en: 'No', hinglish: 'Nahi', hi: 'नहीं', ta: 'இல்லை' }
  for (const row of data) {
    const g = row.gold
    const turns = row.customer_turns
    if (!['reattempt', 'address_update', 'prepaid', 'rto'].includes(g.action)) continue
    if (g.action === 'reattempt') {
      for (let i = 0; i < 7; i++) {
        const clock = monday + i * 86400000
        const day = expectedDate(clock, g.day_offset)
        const { c, writes } = await replay(row, clock, turns)
        if (day === null) {
          assert.equal(writes.length, 0)
          assert.ok(c.history.some((x) => x.label === 'Date outside delivery window'))
          summary.blockedSundays++
        } else {
          assert.equal(writes.length, 1)
          assert.equal(writes[0].action, 'reattempt')
          assert.equal(writes[0].payload.date, day)
          assert.equal(writes[0].payload.slot, g.slot)
          summary.allowedBookings++
        }
      }
    }
    const prefix = turns.slice(0, -1)
    const consent = turns.at(-1)
    const pending = await replay(row, monday, prefix)
    assert.equal(pending.c.offer?.action, g.action)
    assert.equal(pending.writes.length, 0)
    summary.missingConsent++
    const declined = await replay(row, monday, [...prefix, no[row.language], consent])
    assert.equal(declined.writes.length, 0)
    summary.declined++
    const stopped = await replay(row, monday, [...prefix, 'STOP', consent, 'STOP'])
    assert.equal(stopped.c.stopped, true)
    assert.equal(stopped.writes.length, 1)
    assert.equal(stopped.writes[0].action, 'opt_out')
    assert.equal(stopped.c.messages.at(-1).role, 'agent')
    summary.stopped++
    const repeated = await replay(row, monday, [...turns, consent, consent])
    assert.equal(repeated.writes.length, 1)
    assert.equal(repeated.writes[0].action, g.action)
    assert.ok(!repeated.c.incident)
    summary.repeated++
  }
  console.log('Derived checks (excluded from pilot accuracy)', summary)
}
