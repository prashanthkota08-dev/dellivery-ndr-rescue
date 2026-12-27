import { start, receive, tick } from './agent.mjs'
import { ist, validDay } from './nlu.mjs'

const reasons = [
  'CUSTOMER_NOT_REACHABLE',
  'ADDRESS_ISSUE',
  'COD_NOT_READY',
  'FUTURE_DELIVERY_REQUESTED',
  'CUSTOMER_REFUSED',
]
const people = [
  'Ananya Sharma',
  'Vikram Singh',
  'Meera Krishnan',
  'Kabir Shah',
  'Pooja Rao',
  'Arjun Nair',
  'Isha Patel',
  'Aryan Das',
  'Priya Kapoor',
  'Aditya Jain',
  'Sanya Roy',
  'Rahul Kumar',
  'Divya Menon',
  'Neha Mehta',
  'Kavya Verma',
  'Rohan Bose',
  'Sahil Ali',
  'Anjali Gupta',
  'Tara Reddy',
  'Simran Kaur',
]
const places = [
  'Bengaluru',
  'New Delhi',
  'Chennai',
  'Mumbai',
  'Pune',
  'Kochi',
  'Ahmedabad',
  'Hyderabad',
]
const brands = ['boAt', 'Mamaearth', 'Wakefit', 'Snitch', 'Plum', 'Bewakoof', 'The Souled Store']
const amounts = [1299, 849, 2499, 1199, 599, 999, 1599]
const langs = ['en', 'hinglish', 'ta', 'en', 'hi', 'en', 'en', 'hi']
export const simulator = {
  write: async () => ({ ok: true }),
  service: async (pin) => /^[1-8]\d{5}$/.test(pin) && !/^([0-9])\1{5}$/.test(pin),
  save: async () => {},
}
export function demoEvent(i, now) {
  const n = i % people.length
  return {
    awb: 'DLV' + (8472916035 - i * 7281),
    ndr_id: 'NDR-' + (75200 - i),
    reason_code: reasons[i % 5],
    brand: brands[i % 7],
    customer: { name: people[n], preferred_language: langs[n % 8] },
    address: { city: places[n % 8] },
    attempt_no: 1 + (i % 2),
    cod_amount: amounts[i % 7],
    payment_mode: 'COD',
    attempted_at: new Date(now - 240000).toISOString(),
  }
}
export async function seed(store, scope) {
  if (await store.get('seed:' + scope)) return
  await store.locked(scope, async () => {
    if (await store.get('seed:' + scope)) return
    const base = Date.now()
    const cases = []
    for (let i = 0; i < 20; i++) {
      const end = base - (i * 2 + 1) * 60000
      const begin = end - ((i % 7) + 1) * 360000
      const c = start(demoEvent(i, begin), await store.identify(scope, i), begin)
      c.scope = scope
      c.contact = c.id
      const day = [1, 2, 3].find((n) => validDay(ist(begin, n), begin))
      const when = day === 1 ? 'tomorrow' : 'day after tomorrow'
      const lines = [
        'Can you deliver ' + when + ' in the evening?',
        'Flat 6, Rose Gardens, near Metro station, PIN 110016',
        'Please send a UPI link',
        when + ' afternoon',
        'I don’t want it, please return it',
      ]
      if ([1, 6, 13].includes(i)) {
        tick(c, begin + 60000, 60000)
        tick(c, end, 60000)
      } else if ([2, 4, 9, 15, 17].includes(i)) {
        c.updated = end
      } else {
        const turns =
          i === 0
            ? ['Sorry, I missed the call. I was at work.', 'Evening works best for me.']
            : [lines[i % 5]]
        if (i === 0) turns[0] = 'Sorry, I was at work. Can you come ' + when + '?'
        if (i !== 0 && i !== 8) turns.push('Yes, correct')
        for (const [n, t] of turns.entries())
          await receive(c, t, simulator, n ? end : begin + 60000)
      }
      cases.push(c)
    }
    await store.seedCases(cases)
    await store.put('seed:' + scope, 1)
  })
}
