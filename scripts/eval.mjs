import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { receive, start, tick } from '../src/agent.mjs'
import { ist } from '../src/nlu.mjs'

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
for (const row of data) {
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
    monday,
  )
  const writes = []
  const io = {
    save: async () => {},
    service: async (pin) => /^[1-9]\d{5}$/.test(pin),
    write: async (c, action, payload) => writes.push({ action, payload }),
  }
  for (const [i, t] of row.customer_turns.entries())
    await receive(c, t, io, monday + 1000 * (i + 1))
  for (const h of [1, 2, 3]) tick(c, monday + 3600000 * h)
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
    ok &&= body.slot === g.slot && body.date === ist(monday, g.day_offset)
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
