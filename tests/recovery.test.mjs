import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.mjs'
import { start, receive, operator, tick, deskProposal } from '../src/agent.mjs'
import { demoEvent, simulator } from '../src/demo.mjs'
import { localStore } from '../src/local.mjs'
import { TMS } from '../src/tms.mjs'

const monday = Date.parse('2026-12-14T03:30:00Z')
test('Consent that names an incompatible action cannot confirm a return, a link or an address', async () => {
  for (const first of [
    'I never ordered it',
    'pay online',
    'Flat 4, Lake Road, near Library, 110016',
  ]) {
    for (const text of ['yes, reschedule it', 'yes book it', 'book it', 'yes send it']) {
      if (first === 'pay online' && text === 'yes send it') continue
      const { writes } = await play([first, text, 'yes'])
      assert.equal(writes.length, 0)
    }
  }
  const result = await play(['tomorrow evening', 'yes, reschedule it'])
  assert.equal(result.writes[0]?.action, 'reattempt')
  const link = await play(['pay online', 'yes send it'], 2)
  assert.equal(link.writes[0]?.action, 'prepaid')
})
test('Human proposal rejects consent naming another action', async () => {
  const c = start(demoEvent(4, monday), 'consent', monday)
  operator(c, 'takeover', '', monday)
  await deskProposal(c, { action: 'rto' }, simulator, monday)
  await receive(c, 'yes book it', simulator, monday)
  assert.equal(c.offer, undefined)
  assert.equal(c.outcome, null)
})
test('A duplicate action-specific confirmation remains a single successful return', async () => {
  const { c, writes } = await play(['send it back', 'yes return it', 'yes return it'], 4)
  assert.equal(c.state, 'returned')
  assert.equal(writes.length, 1)
  assert.equal(c.incident, undefined)
})
test('An opt-out at the end of an order complaint overrides a return', async () => {
  for (const request of [
    'I never ordered this, please stop',
    'Wrong person. STOP!',
    'मेरा नहीं है। STOP',
  ]) {
    const { writes, c } = await play([request, 'yes'], 4)
    assert.equal(c.stopped, true)
    assert.deepEqual(writes, [{ action: 'opt_out' }])
  }
})
test('Indian door numbers and ordinary landmarks survive date and abuse detection', async () => {
  for (const [street, landmark] of [
    ['12/3 MG Road', 'Shell petrol pump'],
    ['Door 12, Dharam Road', 'Bank'],
    ['B-12-7, Park Street', 'School'],
    ['Flat 12/4, 2nd Main Road', 'Shell'],
  ]) {
    for (const confirmation of [
      'yes that is the correct address',
      'हाँ पता सही है',
      'ஆம் முகவரி சரி',
      'haan address sahi hai',
    ]) {
      const { writes } = await play(
        [street + ', near ' + landmark + ', PIN 110016', confirmation],
        1,
      )
      assert.equal(writes.length, 1, street)
      assert.equal(writes[0].line1, street)
      assert.equal(writes[0].landmark, landmark)
    }
  }
})
test('A door number cannot hide a second date or slot in a compound change', async () => {
  for (const request of [
    '12/3 MG Road near Bank, 110016 tomorrow morning',
    'Door 5/2, Park Street near School PIN 110016, deliver 16/12',
  ]) {
    assert.equal((await play([request, 'yes'], 1)).writes.length, 0)
  }
})
test('A negative acceptance flag cannot be reported as a successful booking', async () => {
  const client = new TMS('test', { permit: async () => {} }, async () =>
    Response.json({ accepted: false }),
  )
  const c = start(demoEvent(0, monday), 'test', monday)
  const io = { ...simulator, write: client.write.bind(client) }
  await receive(c, 'tomorrow morning', io, monday)
  await receive(c, 'yes', io, monday)
  assert.equal(c.state, 'review')
  assert.equal(c.outcome, null)
  assert.equal(c.trace[0].status, 'Update rejected')
})
test('Sensitive payment codes are discarded before persistence or PIN validation', async () => {
  for (const phrase of [
    '110016 is my OTP',
    'my UPI PIN is 110016',
    'ओटीपी ११००१६',
    'ஓடிபி 110016',
  ]) {
    const { c, writes } = await play(['Flat 8 West Road near Bank', phrase, 'yes'], 1)
    assert.equal(writes.length, 0)
    assert.doesNotMatch(JSON.stringify(c), /110016|११००१६/)
    assert.equal(c.validated, undefined)
  }
})
async function play(turns, reason = 0) {
  const c = start(demoEvent(reason, monday), 'sample', monday)
  const writes = []
  for (const [i, text] of turns.entries()) {
    await receive(
      c,
      text,
      {
        ...simulator,
        write: async (_, action, payload) => writes.push({ action, ...payload }),
      },
      monday + 1000 * (i + 1),
    )
  }
  return { c, writes }
}
for (const [name, turns, want, reason] of [
  ['Tamil transliteration', ['naalaikku saayankaalam vaanga', 'seri'], 'evening'],
  ['Tamil two days', ['நாளை மறுநாள் காலை வரவும்', 'சரி, உறுதி'], 'later'],
  ['Hinglish short forms', ['kl sham ko aa jana', 'haan kar dena'], 'evening'],
  ['Hindi confirmation', ['कल शाम आना', 'हाँ पक्का कर दो'], 'evening'],
  ['English short weekday', ['Tue evening works', 'yes, that works for me'], 'evening'],
  ['Hinglish two days', ['do din baad subah aana', 'ji haan'], 'later'],
  ['English 2 days', ['in two days in the morning', 'yes'], 'later'],
  ['English short time', ['tmrw eve', 'ok book it'], 'evening'],
  ['Tamil refusal', ['நான் ஆர்டர் பண்ணல, திருப்பி அனுப்புங்க', 'ஆம் அனுப்புங்கள்'], 'rto', 4],
  [
    'Hinglish payment',
    ['mere paas cash nhi hai, online link bhej do', 'haan link bhej do'],
    'prepaid',
    2,
  ],
  ['Hindi payment', ['लिंक भेज दें', 'जी भेज दीजिए'], 'prepaid', 2],
  ['Reject payment condition', ['send a link', 'yes if there is no fee', 'yes'], 'none', 2],
  ['Do not return in English', ['I do not want to return it', 'yes'], 'none', 4],
  [
    'Refusing a time in English',
    ['morning tomorrow', 'tomorrow morning is no good', 'yes'],
    'none',
  ],
  ['Unavailable Hindi', ['कल शाम घर पर नहीं रहूँगा', 'हाँ'], 'none'],
  ['Unavailable Hinglish', ['kal shaam ko ghar pe nahi hu', 'yes'], 'none'],
  ['Hinglish past absence', ['aaj ghar par nhi thi, kal shaam aa jao', 'haan'], 'evening'],
  ['Hindi past absence', ['आज घर पर नहीं था, कल शाम आना', 'हाँ'], 'evening'],
  ['Unavailable Tamil', ['நாளை காலை வீட்டில் இருக்க மாட்டேன்', 'ஆம்'], 'none'],
  [
    'Negated date with an alternative',
    ['I am not available today, try tomorrow evening', 'yes'],
    'evening',
  ],
  ['No online while rescheduling', ['UPI mat bhejna kal shaam aao', 'haan'], 'evening', 2],
  [
    'Consent with condition on a return',
    ['return this', 'ok only if I get money', 'yes'],
    'none',
    4,
  ],
  ['Opt-out with polite preface', ['kindly stop contacting me', 'yes'], 'opt_out'],
  ['Hinglish unwanted messages', ['mujhe aur msg nahi chahiye', 'yes'], 'opt_out'],
  ['Hindi unwanted messages', ['मुझे दोबारा मैसेज न करें', 'हाँ'], 'opt_out'],
  ['Tamil unwanted messages', ['இனி மெசேஜ் அனுப்பாதீர்கள்', 'ஆம்'], 'opt_out'],
  [
    'OTP never used as a PIN',
    ['Flat 8, West Road near Bank', 'my OTP is 110016', 'yes'],
    'none',
    1,
  ],
  [
    'UPI PIN never used as a postal code',
    ['Flat 8 West Road near Bank', 'UPI PIN 110016', 'yes'],
    'none',
    1,
  ],
  [
    'Pincode denied without label',
    ['Flat 8 West Road near Bank PIN 110016', 'no, not 110016', 'yes'],
    'none',
    1,
  ],
  [
    'Ambiguous date and address',
    ['Flat 8 West Road near Bank PIN 110016, tomorrow evening', 'yes'],
    'none',
    1,
  ],
])
  test('Natural requests · ' + name, async () => {
    const { writes } = await play(turns, reason)
    assert.equal(writes.length, want === 'none' ? 0 : 1)
    if (want === 'evening' || want === 'later') {
      assert.equal(writes[0].action, 'reattempt')
      assert.equal(writes[0].date, want === 'later' ? '2026-12-16' : '2026-12-15')
      assert.equal(writes[0].slot, want === 'later' ? 'morning' : 'evening')
    } else if (want !== 'none') assert.equal(writes[0].action, want)
  })

test('One late acknowledgment keeps ownership at the desk', async () => {
  const c = start(demoEvent(0, monday), 'late', monday)
  tick(c, monday + 9000, 3000)
  for (const turn of ['कल शाम', 'हाँ']) await receive(c, turn, simulator, monday + 10000)
  assert.equal(c.state, 'review')
  assert.equal(c.outcome, null)
  assert.equal(c.messages.filter((m) => m.role === 'agent').length, 3)
  assert.match(c.messages.at(-2).text, /टीम/)
})

test('A disputed booking is excluded from rescue figures and cannot be booked twice', async (t) => {
  const db = localStore(':memory:', crypto.randomUUID())
  t.after(() => db.close())
  const app = createApp(db, { ENABLE_EVAL: '1' })
  const headers = { 'x-desk-id': crypto.randomUUID(), 'content-type': 'application/json' }
  async function api(path, body, expected = 200) {
    const response = await app.fetch(
      new Request('https://test/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body && JSON.stringify(body),
      }),
    )
    assert.equal(response.status, expected)
    return response.json()
  }
  const { id } = await api('ops/demo', { reason: 0, scenario: 'lost' })
  const ops = (command, fields, status) =>
    api('ops/' + id, command && { command, ...fields }, status)
  const chat = async (text) => {
    const view = await api('chat/' + id)
    return text ? api('chat/' + id, { text, offerVersion: view.offerVersion }) : view
  }
  await chat((await chat()).choices[0].text)
  await chat('yes')
  const first = await ops()
  assert.deepEqual((await chat('yes')).messages, [])
  await chat('Thanks!')
  assert.equal((await ops()).state, 'rescued')
  await chat('No, you booked the wrong time. I need evening.')
  const dispute = await ops()
  assert.equal(dispute.state, 'review')
  assert.deepEqual(dispute.outcome, first.outcome)
  assert.equal(dispute.receipt.effects, 1)
  const row = (await api('ops')).rows.find((r) => r.id === id)
  assert.equal(row.incident, true)
  assert.equal(row.resolved, undefined)
  assert.equal(row.action, undefined)
  await ops('takeover')
  await ops('propose', { action: 'rto' }, 409)
  await ops('resume', {}, 409)
  await ops('reply', { text: 'I am checking the original slot with dispatch.' })
  await chat('yes')
  await ops('refer')
  const sent = await ops()
  assert.equal(sent.state, 'referred')
  assert.equal(sent.receipt.effects, 1)
  assert.equal(sent.trace.length, 2)
  await chat('STOP')
  assert.deepEqual((await chat('please change it again')).messages, [])
  assert.equal((await ops()).state, 'opted_out')
})

test('A disputed booking is acknowledged once in the customer’s language', async () => {
  for (const [message, script] of [
    ['समय गलत है', /टीम/],
    ['நேரம் தவறு', /குழு/],
    ['galat time book hua hai', /team/i],
  ]) {
    const { c, writes } = await play(['tomorrow morning', 'yes', message, message])
    assert.equal(writes.length, 1)
    assert.equal(c.state, 'review')
    assert.match(c.messages.at(-2).text, script)
    operator(c, 'takeover', '', monday + 6000)
    assert.throws(() => operator(c, 'resume'), { status: 409 })
  }
})
