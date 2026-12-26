import test from 'node:test'
import assert from 'node:assert/strict'
import { demoEvent, simulator } from '../src/demo.mjs'
import { start, receive } from '../src/agent.mjs'
import { TMS } from '../src/tms.mjs'
import { validDay } from '../src/nlu.mjs'

const monday = Date.parse('2026-12-14T04:00:00Z')
async function run(turns, reason = 0) {
  const c = start(demoEvent(reason, monday), 'field', monday)
  const writes = []
  for (const text of turns)
    await receive(
      c,
      text,
      { ...simulator, write: async (_, action, payload) => writes.push({ action, ...payload }) },
      monday,
    )
  return { c, writes }
}
test('declining online payment is not a parcel refusal', async () => {
  const { writes } = await run(
    ['I don’t want to pay online, cash only tomorrow evening', 'yes confirm'],
    2,
  )
  assert.equal(writes.length, 1)
  assert.equal(writes[0].action, 'reattempt')
  assert.equal(writes[0].slot, 'evening')
})
test('a customer who rejects the day cannot confirm the stale proposal', async () => {
  for (const correction of ['not tomorrow', 'कल नहीं', 'நாளை வேண்டாம்', 'kal nahi']) {
    const { writes } = await run(['tomorrow evening', correction, 'yes'])
    assert.equal(writes.length, 0)
  }
})
test('negating the slot clears it, while retaining a valid date', async () => {
  const { writes } = await run(['tomorrow morning', 'not morning', 'evening', 'yes'])
  assert.equal(writes.length, 1)
  assert.equal(writes[0].date, '2026-12-15')
  assert.equal(writes[0].slot, 'evening')
})
test('multiple possible dates need a new selection', async () => {
  const { c, writes } = await run(['Tomorrow or Thursday evening?', 'yes'])
  assert.equal(c.offer, undefined)
  assert.equal(writes.length, 0)
})
test('an unsupported time cannot reuse a previous morning booking', async () => {
  const { writes } = await run(['tomorrow morning', 'actually tomorrow at 11 pm', 'yes'])
  assert.equal(writes.length, 0)
})
test('invalid dates cannot cross a month boundary by automatic rollover', () => {
  assert.equal(validDay('2027-02-29', Date.parse('2027-02-27T10:00Z')), false)
})
test('landmark may follow the PIN', async () => {
  const { writes } = await run(['Flat 3, Station Road, pin 110016, near the clinic', 'yes'], 1)
  assert.deepEqual(writes, [
    {
      action: 'address_update',
      line1: 'Flat 3, Station Road',
      landmark: 'the clinic',
      city: 'New Delhi',
      pincode: '110016',
    },
  ])
})
test('natural-language opt-outs suppress future requests', async () => {
  for (const t of [
    'Do not send me messages again',
    'Don’t message me',
    'Message bhejna band karo',
    'संदेश भेजना बंद करो',
    'செய்தி அனுப்ப வேண்டாம்',
    'S\u200bTOP',
  ]) {
    const { c, writes } = await run([t, 'hello', 'STOP'])
    assert.equal(c.stopped, true, t)
    assert.equal(c.messages.length, 3)
    assert.deepEqual(writes, [{ action: 'opt_out' }])
  }
})
test('native transport receiver and errors survive Worker deployment', async () => {
  const tms = new TMS(
    'test',
    { permit: async () => {} },
    async function () {
      assert.equal(this, globalThis)
      return Response.json({ error: {} }, { status: 401 })
    },
    async () => {},
  )
  await assert.rejects(() => tms.page(), { code: 'tms_401', status: 401 })
})
