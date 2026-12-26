import { policy } from './policy.mjs'
import { ist, validDay } from './nlu.mjs'
import { say } from './copy.mjs'

export function dates(now = Date.now()) {
  return [0, 1, 2, 3].map((n) => ist(now, n)).filter((d) => validDay(d, now))
}

// Every choice goes back through the same natural-language and policy checks.
export function choices(c, now = Date.now()) {
  if (
    c.stopped ||
    c.pending ||
    c.resolved ||
    !['confirm', 'active', 'waiting', 'human'].includes(c.state)
  )
    return []
  const local = (en, hi, hinglish, ta) => ({ en, hi, hinglish, ta })[c.lang] || en
  const button = (text, label = text) => ({ text, label })
  if (c.offer)
    return [
      button(local('Yes, confirm', 'हाँ, सही है', 'Haan, sahi hai', 'ஆம், சரி')),
      button(local('No', 'नहीं', 'Nahi', 'இல்லை')),
    ]
  if (c.state === 'human' || c.phase === 'address_update') return []
  const actions = policy(c.brand).actions
  const result = []
  if (c.reason === 'COD_NOT_READY' && c.mode === 'COD' && actions.includes('prepaid'))
    result.push(
      button(local('Pay online', 'ऑनलाइन भुगतान', 'Online pay karna hai', 'ஆன்லைனில் பணம்')),
    )
  if (c.reason === 'CUSTOMER_REFUSED' && actions.includes('rto'))
    result.push(button(local('Return to seller', 'वापस भेजो', 'Wapas bhejo', 'திருப்பி அனுப்பு')))
  if (actions.includes('reattempt')) {
    const days = dates(now)
    const day = days.includes(c.draft.date) ? c.draft.date : days.find((d) => d > ist(now))
    const pretty = new Intl.DateTimeFormat({ hi: 'hi-IN', ta: 'ta-IN' }[c.lang] || 'en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(day + 'T00:00Z'))
    for (const key of ['morning', 'afternoon', 'evening']) {
      const slot = say(c, key)
      result.push({ ...button(day + ' ' + slot, pretty + ' · ' + slot), day, slot })
    }
  }
  return result
}
