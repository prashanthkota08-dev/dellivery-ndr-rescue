// Cookie-free acceptance test. Creates only synthetic chats in a fresh demo partition.
import assert from 'node:assert/strict'
import { ist, validDay } from '../src/nlu.mjs'
const base = new URL(process.argv[2] || 'http://127.0.0.1:8787')
const desk = crypto.randomUUID()
async function call(path, body, expected = 200) {
  const res = await fetch(new URL('/api/' + path, base), {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-desk-id': desk },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  assert.equal(res.status, expected, path.split('/')[0] + ' returned HTTP ' + res.status)
  return res.json()
}
const page = await fetch(base, { redirect: 'error' })
assert.equal(page.status, 200)
assert.match(await page.text(), /NDR Rescue/)
for (const path of ['/desk.js', '/style.css', '/icons.json']) {
  const asset = await fetch(new URL(path, base), { redirect: 'error' })
  assert.equal(asset.status, 200)
  assert.ok((await asset.text()).length > 100)
}
console.log('PASS anonymous desk and assets')
const health = await call('health')
assert.equal(health.eval, true, 'Enable ENABLE_EVAL=1 to check evaluation routes')
await call('eval/conversations', {}, 400)
await call('eval/conversations/' + '0'.repeat(64) + '/messages', { text: 'test' }, 404)
console.log('PASS both evaluation routes respond to invalid inputs')
const initial = await call('ops')
const views = new Map()
async function send(id, text) {
  const path = 'chat/' + id
  const { offerVersion } = views.get(id) || (await call(path))
  const reply = await call(path, { text, offerVersion, includeView: true })
  assert.ok(reply.view?.messages)
  assert.equal(reply.view.trace, undefined)
  views.set(id, reply.view)
  return reply
}
assert.ok(initial.demo, 'Run against a demo instance only')
const fresh = async (reason) => {
  const { id } = await call('ops/demo', { reason })
  return {
    customer: (text) => send(id, text),
    desk: (command, text) => call('ops/' + id, { command, text }),
    read: () => call('ops/' + id),
  }
}
const order = await fresh(0)
const offset = [1, 2].find((i) => validDay(ist(Date.now(), i), Date.now()))
const day = offset === 1 ? 'kal' : 'parso'
await order.customer(day + ' subah')
assert.equal((await order.read()).state, 'confirm')
await order.customer('not morning')
await order.customer('yes')
assert.equal((await order.read()).outcome, null)
await order.customer(day + ' shaam')
await order.customer('haan sahi hai')
await order.customer('yes')
const result = await order.read()
assert.equal(result.outcome.payload.slot, 'evening')
assert.equal(result.history.filter((t) => t.label.startsWith('TMS confirmed')).length, 1)
console.log('PASS new slot, stale confirmation rejection and duplicate suppression')
const addr = await fresh(1)
await addr.customer('House 8, Park Street, PIN 11001, near Central School')
assert.ok((await addr.read()).history.some((t) => t.label === 'PIN rejected'))
await addr.customer('110016')
await addr.customer('हाँ, सही है')
assert.equal((await addr.read()).outcome.payload.landmark, 'Central School')
console.log('PASS invalid PIN, corrected address and Hindi confirmation')
const pay = await fresh(2)
const ask = await pay.customer('ஆன்லைனில் செலுத்தலாமா?')
assert.match(ask.messages[0].text, /ஆன்லைனில்/)
await pay.customer('ஆம், சரி')
assert.equal((await pay.read()).outcome.action, 'prepaid')
console.log('PASS Tamil prepaid switch')
const refusal = await fresh(4)
await refusal.customer('I never ordered this')
assert.equal((await refusal.read()).outcome, null)
await refusal.customer('yes')
assert.equal((await refusal.read()).state, 'returned')
const abuse = await fresh(0)
await abuse.customer('you are an idiot')
assert.equal((await abuse.read()).state, 'closed')
const hand = await fresh(3)
await hand.customer('Give me a discount')
assert.equal((await hand.read()).outcome, null)
await hand.desk('takeover')
assert.deepEqual((await hand.customer('Tomorrow morning')).messages, [])
await hand.desk('reply', 'I will check with the desk.')
assert.equal((await hand.read()).messages.at(-1).role, 'ops')
await hand.customer('Do not send me messages again')
assert.equal((await hand.read()).state, 'opted_out')
assert.deepEqual((await hand.customer('hello')).messages, [])
console.log('PASS refusal, abuse closure, human takeover and STOP')
const final = await call('ops')
assert.equal(final.rows.length, initial.rows.length + 6)
assert.equal(
  final.rows.filter((x) => x.resolved).length,
  initial.rows.filter((x) => x.resolved).length + 4,
)
console.log('PASS operator metrics reflect the synthetic outcomes')
const drill = async (scenario, lang = 'en') => {
  const { id } = await call('ops/demo', { reason: 0, scenario, lang })
  return {
    view: async () => {
      const view = await call('chat/' + id)
      views.set(id, view)
      return view
    },
    say: (text) => send(id, text),
    stale: (offerVersion) => call('chat/' + id, { text: 'yes', offerVersion }, 409),
    desk: (body) => call('ops/' + id, body),
  }
}
const quiet = await drill('quiet')
const lost = await drill('lost', 'ta')
await lost.say((await lost.view()).choices.at(-1).text)
const answer = (await lost.view()).choices[0].text
await lost.say(answer)
await lost.say(answer)
const audit = await lost.desk()
assert.equal(audit.outcome.payload.slot, 'evening')
assert.equal(audit.receipt.effects, 1)
assert.deepEqual(
  audit.trace.map((x) => x.status),
  ['No receipt', 'HTTP 200'],
)
assert.equal(audit.trace[0].ref, audit.trace[1].ref)
assert.equal((await lost.view()).trace, undefined)
console.log('PASS Tamil quick replies, retry with same key, one committed simulator change')
const guided = await drill('normal', 'hi')
const c = await guided.desk({ command: 'takeover' })
const cmd = { command: 'propose', action: 'reattempt', date: c.dates.at(-1), slot: 'afternoon' }
await guided.desk(cmd)
const oldOffer = (await guided.view()).offerVersion
await guided.say('नहीं')
await guided.say('हाँ')
assert.equal((await guided.desk({ command: 'verify' })).effects, 0)
await guided.desk({ ...cmd, slot: 'evening' })
await guided.view()
assert.equal((await guided.stale(oldOffer)).error, 'offer_changed')
assert.equal((await guided.desk({ command: 'verify' })).effects, 0)
await guided.say('हाँ, सही है')
assert.equal((await guided.desk()).outcome.payload.slot, 'evening')
console.log('PASS desk proposal rejects a stale browser confirmation and needs fresh consent')
const keep = await fresh(4)
const nextDate = ist(Date.now(), offset)
await keep.customer("Don't send it back, deliver " + nextDate + ' at 18:30')
const keepOffer = await keep.read()
assert.equal(keepOffer.state, 'confirm')
await keep.customer('yes')
const retained = await keep.read()
assert.equal(retained.outcome.action, 'reattempt')
assert.equal(retained.outcome.payload.slot, 'evening')
assert.equal(retained.outcome.payload.date, nextDate)
const change = await fresh(1)
await change.customer('Flat 8, Park Road, near the library, PIN 110016')
await change.customer('That is the wrong PIN')
await change.customer('yes')
assert.equal((await change.read()).outcome, null)
await change.customer('११० ०१७')
await change.customer('हाँ')
assert.equal((await change.read()).outcome.payload.pincode, '110017')
console.log('PASS negated return, 24-hour time and disputed PIN followed by Hindi digits')
const due = await quiet.desk()
assert.equal(due.reviewAt - due.created, 30000)
await new Promise((resolve) => setTimeout(resolve, Math.max(0, due.reviewAt - Date.now() + 1200)))
assert.equal((await quiet.view()).messages.length, 2)
const silent = await quiet.desk()
assert.equal(silent.state, 'review')
assert.equal(silent.history.filter((h) => h.label === 'One-time reminder').length, 1)
console.log('PASS timed handoff after exactly one reminder')
await quiet.say('कल शाम आना')
const late = await quiet.desk()
assert.equal(late.lateReply, true)
assert.equal(late.state, 'review')
assert.match(late.messages.at(-1).text, /टीम/)
console.log('PASS late reply acknowledged while the operator retains control')
await lost.say('நேரம் தவறு')
assert.equal((await lost.desk()).state, 'review')
await lost.desk({ command: 'takeover' })
await lost.desk({ command: 'reply', text: 'Checking with dispatch.' })
await lost.desk({ command: 'refer' })
const incident = await lost.desk()
assert.equal(incident.state, 'referred')
assert.equal(incident.receipt.effects, 1)
assert.equal(incident.trace.length, 2)
assert.equal(incident.outcome.payload.slot, 'evening')
console.log('PASS disputed booking preserves the original receipt and records dispatch handoff')
await guided.desk({ command: 'simulate_scan', result: 'delivered' })
const observed = await guided.desk()
assert.equal(observed.scan.result, 'delivered')
assert.equal(observed.scan.nextAttempt, true)
const newRows = (await call('ops')).rows
assert.ok(newRows.find((x) => x.id === observed.id).scan)
assert.equal(newRows.find((x) => x.id === incident.id).resolved, undefined)
console.log('PASS simulated final outcome tracked separately from disputed updates')
const secure = await fresh(1)
await secure.customer('Flat 9, Test Road near School')
await secure.customer('My OTP is 110016')
await secure.customer('yes')
const protectedCase = await secure.read()
assert.equal(protectedCase.outcome, null)
assert.doesNotMatch(JSON.stringify(protectedCase.messages), /110016/)
console.log('PASS OTP discarded without address change')
const declined = await fresh(0)
await declined.customer(day + ' shaam ko ghar pe nahi hu')
await declined.customer('haan')
assert.equal((await declined.read()).outcome, null)
console.log('PASS unavailable customer is not booked')
const mismatch = await fresh(4)
await mismatch.customer('Send it back')
assert.equal((await mismatch.read()).state, 'confirm')
await mismatch.customer('Yes, reschedule it')
await mismatch.customer('Yes')
assert.equal((await mismatch.read()).outcome, null)
await mismatch.customer('Wrong order, please STOP')
assert.equal((await mismatch.read()).state, 'opted_out')
console.log('PASS contradictory consent cannot authorise a return, and a trailing STOP opts out')
const flat = await fresh(1)
await flat.customer('12/3 MG Road, near Shell petrol pump, PIN 110016')
await flat.customer('हाँ पता सही है')
const corrected = await flat.read()
assert.equal(corrected.outcome.payload.line1, '12/3 MG Road')
assert.equal(corrected.outcome.payload.landmark, 'Shell petrol pump')
assert.equal(corrected.receipt.effects, 1)
console.log('PASS a door number with a slash and a landmark containing an abuse substring')
console.log(
  'These checks never submit to the remote TMS. Use scripts/smoke.mjs for a real sandbox write.',
)
