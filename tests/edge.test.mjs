// Synthetic regression cases outside the supplied 300. Nothing here reads the pilot pack.
import test from 'node:test'
import assert from 'node:assert/strict'
import { start, receive } from '../src/agent.mjs'
import { demoEvent, simulator } from '../src/demo.mjs'

const now = Date.parse('2026-12-14T04:30Z') // Monday, 10am IST
const address = 'Flat 12, Park Road, near City Bank, pin 110016'
const sameDay = '2026-12-14',
  tomorrow = '2026-12-15',
  later = '2026-12-16'
const slot = (date, slot) => ({ action: 'reattempt', date, slot })
const corrected = (pincode, landmark = 'City Bank') => ({
  action: 'address_update',
  pincode,
  landmark,
  line1: 'Flat 12, Park Road',
})
const scenarios = [
  [
    'Missed call today, available tomorrow',
    0,
    ["I wasn't home today, deliver tomorrow after 5 pm", 'yes'],
    slot(tomorrow, 'evening'),
  ],
  [
    'Hinglish change of day',
    0,
    ['aaj nahi kal shaam ko kar do', 'haan'],
    slot(tomorrow, 'evening'),
  ],
  ['Hindi change of day', 0, ['कल नहीं, परसों शाम को आना', 'हाँ'], slot(later, 'evening')],
  [
    'Tamil change of day',
    0,
    ['இன்று வேண்டாம், நாளை மாலை அனுப்பவும்', 'ஆம்'],
    slot(tomorrow, 'evening'),
  ],
  [
    'Rejecting a whole window',
    0,
    ['tomorrow morning', "I can't make it tomorrow morning", 'yes'],
    null,
  ],
  [
    'Rejecting a time in Hindi',
    0,
    ['कल सुबह', 'सुबह नहीं शाम को', 'हाँ'],
    slot(tomorrow, 'evening'),
  ],
  ['Competing positive windows', 0, ['tomorrow morning or evening', 'yes'], null],
  [
    'Named date replaces draft',
    0,
    ['tomorrow morning', 'actually I want it on 16 December at 6pm', 'yes'],
    slot(later, 'evening'),
  ],
  ['Explicit numeric day and time', 0, ['16/12/2026 at 18:30', 'yes'], slot(later, 'evening')],
  ['Out-of-range correction', 0, ['tomorrow morning', '25/12 at 6pm', 'yes'], null],
  ['Use a 24-hour clock', 0, ['tomorrow at 18:30', 'yes'], slot(tomorrow, 'evening')],
  ['Midnight is not a morning slot', 0, ['tomorrow at 12:15 am', 'yes'], null],
  ['Mixed times are ambiguous', 0, ['tomorrow 10am or 6pm', 'yes'], null],
  ['Same-day request', 0, ['today afternoon', 'yes'], slot(sameDay, 'afternoon')],
  ['Conversational Hinglish confirmation', 0, ['kal shaam', 'haanji'], slot(tomorrow, 'evening')],
  [
    'Cash rather than a payment link',
    2,
    ["I don't want a link, try tomorrow afternoon and I'll pay cash", 'yes'],
    slot(tomorrow, 'afternoon'),
  ],
  ['Prepaid via UPI', 2, ['no cash now, let me pay via UPI', 'yes please'], { action: 'prepaid' }],
  [
    'Negated return in English',
    4,
    ["Don't send it back, I'll take it tomorrow morning", 'yes'],
    slot(tomorrow, 'morning'),
  ],
  ['Negated return in Hindi', 4, ['वापस मत भेजना, कल सुबह आना', 'हाँ'], slot(tomorrow, 'morning')],
  [
    'Negated return in Hinglish',
    4,
    ['wapas mat bhejo kal shaam aa jana', 'haan'],
    slot(tomorrow, 'evening'),
  ],
  [
    'Negated return in Tamil',
    4,
    ['திருப்பி அனுப்ப வேண்டாம், நாளை காலை அனுப்பவும்', 'ஆம்'],
    slot(tomorrow, 'morning'),
  ],
  [
    'Family order with conflicting directions',
    4,
    ['I did not order this, my sister did, please deliver tomorrow morning', 'yes'],
    null,
  ],
  [
    'Delivered shipment belongs in review',
    4,
    ["I already got the order, please don't deliver again", 'yes'],
    null,
    'review',
  ],
  ['Wrong recipient', 4, ['wrong number', 'yes'], null, 'review'],
  [
    'Spaced postal code after a separate landmark',
    1,
    ['Flat 12, Park Road', 'Near City Bank', '110 016', 'yes'],
    corrected('110016'),
  ],
  ['Wrong PIN invalidates address consent', 1, [address, "that's the wrong PIN", 'yes'], null],
  [
    'Negated landmark invalidates address consent',
    1,
    [address, 'No, not near City Bank', 'yes'],
    null,
  ],
  [
    'Hindi numbers in a full address',
    1,
    ['मकान १२, पार्क रोड, स्कूल के पास, पिन ११००१६', 'हाँ'],
    { action: 'address_update', pincode: '110016', landmark: 'स्कूल', line1: 'मकान 12, पार्क रोड' },
  ],
  ['Correct only the PIN', 1, [address, 'please change to 110017', 'yes'], corrected('110017')],
  [
    'Correct only the landmark',
    1,
    [address, 'No, just change landmark to Post Office', 'yes'],
    corrected('110016', 'Post Office'),
  ],
  [
    'Explicit PIN correction after rejection',
    1,
    [address, 'pin galat hai', '110017', 'haan'],
    corrected('110017'),
  ],
  [
    'Hinglish message suppression',
    0,
    ['mera order nahi hai, message mat karna', 'yes'],
    { action: 'opt_out' },
    'opted_out',
  ],
  ['Ordinary address still requires consent', 1, [address], null, 'confirm'],
  [
    'Return request remains available',
    4,
    ['Never placed this order. Send it back', 'Yes, please'],
    { action: 'rto' },
  ],
]
for (const [title, reason, turns, expected, state] of scenarios)
  test(title, async () => {
    const c = start(demoEvent(reason, now), 'edge', now)
    const writes = []
    for (const text of turns) {
      assert.equal(
        writes.some((x) => x.action !== 'opt_out'),
        false,
        'premature TMS change',
      )
      await receive(
        c,
        text,
        { ...simulator, write: async (_, action, payload) => writes.push({ action, ...payload }) },
        now,
      )
    }
    assert.equal(writes.length, expected ? 1 : 0)
    if (expected)
      for (const [key, value] of Object.entries(expected)) assert.equal(writes[0][key], value, key)
    if (state) assert.equal(c.state, state)
  })
