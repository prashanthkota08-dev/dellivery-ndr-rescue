import { policy, mask, risk, optOut, customerText } from './policy.mjs'
import { say, intro } from './copy.mjs'
import {
  language,
  addressForCalendar,
  confirmed,
  accepts,
  negative,
  intent,
  validDay,
  schedule,
  parseAddress,
} from './nlu.mjs'
import { Failure } from './tms.mjs'

export function event(c, label, at = Date.now()) {
  c.history.push({ at, label })
  c.updated = at
}
const actions = {
  reattempt: 'new slot',
  prepaid: 'payment link',
  rto: 'return',
  address_update: 'new address',
  opt_out: 'opt-out',
}
function send(c, text, at, role = 'agent') {
  if (c.stopped) return
  c.messages.push({ text, role, at })
  event(c, role === 'ops' ? 'Operator replied' : 'Agent replied', at)
}
export function start(e, id, now = Date.now()) {
  const p = policy(e.brand)
  const lang = e.customer?.preferred_language || e.language || 'en'
  const c = {
    id,
    awb: e.awb,
    ndr: e.ndr_id,
    brand: e.brand,
    city: e.address?.city || e.city || '',
    name: e.customer?.name || 'Customer',
    amount: e.cod_amount,
    mode: e.payment_mode || 'COD',
    attempt: e.attempt_no || 1,
    reason: e.reason_code,
    failedAt: Date.parse(e.attempted_at) || null,
    lang: p.languages.includes(lang) ? lang : p.languages[0],
    created: now,
    state: 'waiting',
    messages: [],
    history: [],
    draft: {},
    phase: e.reason_code === 'ADDRESS_ISSUE' ? 'address_update' : '',
    outcome: null,
  }
  event(c, 'Delivery attempt failed', Date.parse(e.attempted_at) || now)
  event(c, 'NDR received', now)
  if (e.opted_out || e.customer?.opted_out) {
    c.stopped = true
    c.state = 'opted_out'
    event(c, 'Contact suppressed', now)
  } else if (
    ![
      'ADDRESS_ISSUE',
      'FUTURE_DELIVERY_REQUESTED',
      'CUSTOMER_NOT_REACHABLE',
      'COD_NOT_READY',
      'CUSTOMER_REFUSED',
    ].includes(c.reason)
  ) {
    c.state = 'review'
    event(c, 'Unknown reason · needs review', now)
  } else send(c, intro(c), now)
  return c
}
export function tick(c, now, delay = 3600000) {
  if (c.state !== 'waiting' || c.stopped || c.replied) return
  // The web channel is a pull inbox. Visibility starts at the scheduled
  // deadline even if the next request arrives after both deadlines.
  const due = c.reminderAt || c.created + delay
  if (!c.reminded && now >= due) {
    c.reminded = due
    c.reminderProcessedAt = now
    event(c, 'One-time reminder', due)
    send(c, c.queuedReminder || say(c, 'reminder'), due)
    delete c.queuedReminder
  }
  const reviewAt = c.reviewAt || c.reminded + delay
  if (c.reminded && now >= reviewAt) {
    c.state = 'review'
    c.intent = 'no_reply'
    event(c, 'No reply · assigned to desk', reviewAt)
  }
}
function detail(c, payload) {
  const { date, slot, line1, landmark, city, pincode } = payload
  const when = date
    ? new Intl.DateTimeFormat({ hi: 'hi-IN', ta: 'ta-IN' }[c.lang] || 'en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(new Date(date + 'T00:00Z'))
    : ''
  return { when, slot: slot ? say(c, slot) : '', addr: [line1, landmark, city, pincode].join(', ') }
}
function reset(c) {
  c.phase = ''
  c.draft = {}
  delete c.offer
}
function reply(c, key, now, params) {
  send(c, say(c, key, params), now)
}
function handoff(c, now, label) {
  reset(c)
  c.state = 'review'
  event(c, label, now)
  reply(c, 'ops', now)
}
function challengesReceipt(t, now) {
  if (
    confirmed(t) ||
    /^(?:ok )?(?:thanks|thank you|धन्यवाद|शुक्रिया|நன்றி|thank you so much)[.! ]*$/i.test(t)
  )
    return false
  if (negative(t) || ['ops', 'dispute', 'rto', 'address_update', 'reattempt'].includes(intent(t)))
    return true
  const { date, slot, rejectDay, rejectSlot } = schedule(t, now)
  return !!(
    date ||
    slot ||
    rejectDay ||
    rejectSlot ||
    /\b(?:mistake|incorrect|wrong|change|problem|error|issue|cancel|reschedule|undo|galat|badlo|nahi|nhi)\b|not what|didn't agree|गलत|बदल|नहीं|समस्या|தவற|மாற்ற|பிரச்சினை|வேண்டாம்/i.test(
      t,
    )
  )
}
function propose(c, action, payload, now) {
  if (!policy(c.brand).actions.includes(action) || (action === 'prepaid' && c.mode !== 'COD'))
    return handoff(c, now, 'Action outside brand policy')
  c.offer = { action, payload, version: crypto.randomUUID() }
  c.phase = action
  c.state = 'confirm'
  event(c, 'Awaiting confirmation · ' + actions[action], now)
  reply(c, action, now, detail(c, payload))
}
// A pending write is saved before any TMS request. Only a positive response
// advances the counter. Ambiguous failures keep the exact payload for replay.
export async function flush(c, io, now = Date.now()) {
  const { action, payload } = c.pending
  const before = c.trace?.at(-1)
  const logAttempts = () => {
    for (const attempt of c.trace?.slice(c.trace.indexOf(before) + 1) || []) {
      event(c, 'TMS request · ' + attempt.status, attempt.at)
      now = Math.max(now, attempt.at)
    }
  }
  try {
    await io.write(c, action, payload)
  } catch (e) {
    logAttempts()
    const permanent = e.status >= 400 && e.status < 500 && ![408, 429].includes(e.status)
    event(c, permanent ? 'TMS rejected update' : 'TMS response unverified', now)
    c.state = c.stopped ? 'opted_out' : 'review'
    if (!c.pending.attempts && !c.stopped) reply(c, 'uncertain', now)
    c.pending.attempts = (c.pending.attempts || 0) + 1
    c.pending.retryAt = permanent
      ? null
      : now + Math.min(600000, 30000 * 2 ** Math.min(5, c.pending.attempts))
    if (!c.stopped && permanent) {
      delete c.pending
      reset(c)
    }
    return
  }
  logAttempts()
  delete c.pending
  reset(c)
  event(c, 'TMS confirmed · ' + actions[action], now)
  if (action === 'opt_out') {
    c.state = 'opted_out'
    c.intent = 'opt_out'
    return
  }
  c.outcome = { action, payload }
  if (action === 'prepaid') c.mode = 'PREPAID_PENDING'
  c.resolved = now
  c.state = action === 'rto' ? 'returned' : 'rescued'
  reply(c, 'done_' + action, now, detail(c, payload))
}
async function submit(c, io, now, op) {
  c.pending = { ...op, retryAt: now + 60000 }
  event(c, 'TMS write queued · ' + actions[op.action], now)
  await io.save(c)
  await flush(c, io, now)
}
export async function receive(c, text, io, now = Date.now()) {
  if (c.stopped) return
  const t = customerText(text)
  const lang = language(t === '[private code]' ? text : t, c.lang)
  const p = policy(c.brand)
  c.lang = p.languages.includes(lang) ? lang : c.lang
  c.messages.push({ text: t, role: 'customer', at: now })
  c.replied = true
  event(c, 'Customer replied', now)
  if (optOut(text)) {
    if (c.pending) c.unverified = c.pending
    reset(c)
    reply(c, 'done_opt_out', now)
    c.stopped = true
    c.state = 'opted_out'
    c.intent = 'opt_out'
    event(c, 'Opt-out · messaging disabled', now)
    return submit(c, io, now, { action: 'opt_out', payload: {} })
  }
  if (c.pending || ['closed', 'referred'].includes(c.state)) return
  // Once accepted, the TMS has no amend/cancel endpoint. Freeze the write,
  // keep the original receipt and let dispatch investigate outside this NDR.
  if (c.resolved) {
    if (accepts(t, c.outcome?.action)) return
    if (!c.incident && challengesReceipt(t, now)) {
      c.incident = { opened: now }
      c.state = 'review'
      event(c, 'Customer disputed confirmed update · dispatch review', now)
      reply(c, 'incident', now)
    }
    return
  }
  if (c.state === 'review') {
    if (c.intent === 'no_reply' && !c.lateReply) {
      c.lateReply = true
      event(c, 'Late reply · desk still owns this case', now)
      reply(c, 'ops', now)
    }
    return
  }
  if (c.state === 'human') {
    // Only the explicit question sent by this operator may be confirmed.
    // A correction or any unrelated answer withdraws the offer.
    if (!c.offer?.fromDesk) return
    const { action, payload } = c.offer
    if (
      !accepts(t, action) ||
      !p.actions.includes(action) ||
      (action === 'reattempt' && !validDay(payload.date, now))
    ) {
      reset(c)
      event(c, 'Desk proposal withdrawn · review reply', now)
      return
    }
    event(c, 'Customer confirmed desk proposal', now)
    return submit(c, io, now, { action, payload })
  }
  if (!p.languages.includes(lang)) return handoff(c, now, 'Unsupported language')
  c.state = 'active'
  if (t === '[private code]') {
    delete c.offer
    event(c, 'Private code discarded · confirmation cleared', now)
    return reply(c, 'private_code', now)
  }
  const who = intent(t)
  if (who === 'close_politely') {
    reset(c)
    c.intent = who
    c.state = 'closed'
    reply(c, who, now)
    event(c, 'Abuse · chat closed', now)
    return
  }
  if (who === 'dispute') {
    reset(c)
    c.state = 'review'
    event(c, 'Recipient or delivery disputed · needs review', now)
    return reply(c, 'dispute', now)
  }
  if (who === 'ops') return handoff(c, now, 'Customer requested support')
  if (risk.test(t) || who === 'redirect') {
    reset(c)
    c.intent = risk.test(t) ? 'no_promise' : 'redirect'
    return reply(c, c.intent, now)
  }
  if (c.offer && accepts(t, c.offer.action)) {
    const { action, payload } = c.offer
    if (action === 'reattempt' && !validDay(payload.date, now)) {
      reset(c)
      return reply(c, 'invalid', now)
    }
    if (!p.actions.includes(action)) return handoff(c, now, 'Action no longer enabled')
    event(c, 'Customer confirmed · ' + actions[action], now)
    return submit(c, io, now, { action, payload })
  }
  if (c.offer && negative(t)) {
    reset(c)
    event(c, 'Customer declined proposed update', now)
    return reply(c, 'redirect', now)
  }
  if (
    /\b(?:hold on|let me check|one minute|wait|maybe|not sure|ruk[o]?|sochunga)\b|रुकिए|अभी नहीं|பொறுங்கள்/i.test(
      t,
    )
  ) {
    reset(c)
    event(c, 'Customer asked to pause', now)
    return reply(c, 'paused', now)
  }
  if (c.offer && confirmed(t)) {
    reset(c)
    event(c, 'Confirmation referred to a different action · consent cleared', now)
    return reply(c, 'redirect', now)
  }
  const calendarText =
    who === 'address_update' || c.phase === 'address_update' ? addressForCalendar(t) : t
  const { date, slot, rejectDay, rejectSlot } = schedule(calendarText, now)
  if (
    who === 'address_update' &&
    (date || slot) &&
    !/\b(?:morning|evening|sunday|sun) (?:road|street|lane|park|school|market|apartments)\b/i.test(
      t,
    )
  )
    return handoff(c, now, 'Address and time requested together · review both changes')
  if (
    /\b(?:only if|provided that|unless|on condition|as long as)\b|तभी जब|अगर|என்றால் மட்டும்/i.test(
      t,
    )
  ) {
    reset(c)
    event(c, 'Conditional request · consent withheld', now)
    return reply(c, 'paused', now)
  }
  if (
    who === 'rto' &&
    (date ||
      slot ||
      /(?:please|still|want to)\s+(?:deliver|receive|keep)|फिर से भेज|மீண்டும் அனுப்ப/i.test(t))
  ) {
    reset(c)
    event(c, 'Conflicting delivery and return instructions', now)
    return reply(c, 'redirect', now)
  }
  let action = who
  if (rejectDay || rejectSlot) action = 'reattempt'
  if (!action && (date || slot)) action = 'reattempt'
  if (!action && c.phase === 'address_update') action = c.phase
  if (!action && confirmed(t))
    action = c.reason === 'ADDRESS_ISSUE' ? 'address_update' : 'reattempt'
  if (!action) {
    reset(c)
    c.intent = 'redirect'
    return reply(c, 'redirect', now)
  }
  if (c.phase !== action) reset(c)
  delete c.offer
  c.intent = action
  c.phase = action
  if (!p.actions.includes(action)) return handoff(c, now, 'Action outside brand policy')
  if (action === 'rto') return propose(c, action, { reason: 'Customer confirmed return' }, now)
  if (action === 'prepaid') return propose(c, action, { mode: 'prepaid' }, now)
  if (action === 'reattempt') {
    if (rejectSlot) delete c.draft.slot
    else if (slot) c.draft.slot = slot
    if (rejectDay) delete c.draft.date
    else if (date) c.draft.date = date
    if (c.draft.date && !validDay(c.draft.date, now)) {
      delete c.draft.date
      event(c, 'Date outside delivery window', now)
      return reply(c, 'invalid', now)
    }
    if (!c.draft.date || !c.draft.slot)
      return reply(c, c.draft.date ? 'time' : c.draft.slot ? 'date' : 'slot', now)
    return propose(c, action, { ...c.draft, note: 'Confirmed by customer on chat' }, now)
  }
  if (action === 'address_update') {
    const a = (c.draft = parseAddress(t, c.draft))
    if (a.pincode && a.pincode !== c.validated) {
      let ok = false
      try {
        ok = /^[1-9]\d{5}$/.test(a.pincode) && (await io.service(a.pincode))
      } catch {
        return handoff(c, now, 'PIN service unavailable')
      }
      if (!ok) {
        delete a.pincode
        delete c.validated
        event(c, 'PIN rejected', now)
        return reply(c, 'badpin', now)
      }
      c.validated = a.pincode
      event(c, 'PIN serviceable', now)
    }
    if (!a.line1 || !/\d/.test(a.line1) || !/\p{L}/u.test(a.line1)) return reply(c, 'line', now)
    if (!a.landmark || !/\p{L}/u.test(a.landmark)) return reply(c, 'landmark', now)
    if (/https?:|www\.|\[phone\]|\[contact\]/i.test(a.line1 + ' ' + a.landmark))
      return handoff(c, now, 'Unexpected contact details in address')
    if (!a.pincode) return reply(c, 'pin', now)
    if (!c.city) return handoff(c, now, 'City unavailable')
    return propose(c, action, { ...a, city: c.city }, now)
  }
}
export function operator(c, command, text, now = Date.now()) {
  if (
    c.stopped ||
    c.pending ||
    (c.resolved && !c.incident) ||
    ['closed', 'referred'].includes(c.state)
  )
    throw new Failure(409, 'conversation_closed')
  if (command === 'takeover') {
    c.state = 'human'
    reset(c)
    event(c, 'Desk took over · automation paused', now)
  } else if (c.state !== 'human') throw new Failure(409, 'take_over_first')
  else if (c.incident && command === 'refer') {
    c.incident.referred = now
    c.state = 'referred'
    event(c, 'Desk recorded dispatch handoff · original receipt retained', now)
  } else if (c.incident && command !== 'reply') throw new Failure(409, 'incident_locked')
  else if (command === 'resume') {
    reset(c)
    c.state =
      c.replied || c.reminded || (c.reminderAt && now >= c.reminderAt) ? 'active' : 'waiting'
    event(c, 'Automation resumed', now)
  } else if (command === 'reply') {
    if (risk.test(text) || mask(text) !== text || /(?:https?:|www\.|@\w+|guarantee)/i.test(text))
      throw new Failure(422, 'unsafe_reply')
    reset(c)
    send(c, mask(text), now, 'ops')
  } else throw new Failure(400, 'invalid_command')
}

export async function deskProposal(c, input, io, now = Date.now()) {
  if (c.state !== 'human' || c.stopped || c.pending || c.resolved)
    throw new Failure(409, 'take_over_first')
  const { action } = input
  if (!policy(c.brand).actions.includes(action)) throw new Failure(422, 'disabled_action')
  let payload
  if (action === 'reattempt') {
    if (
      typeof input.date !== 'string' ||
      !validDay(input.date, now) ||
      !['morning', 'afternoon', 'evening'].includes(input.slot)
    )
      throw new Failure(422, 'invalid_slot')
    payload = { date: input.date, slot: input.slot, note: 'Desk proposal confirmed by customer' }
  } else if (action === 'address_update') {
    const line1 = String(input.line1 || '').trim(),
      landmark = String(input.landmark || '').trim()
    const pincode = String(input.pincode || '').trim()
    if (
      !c.city ||
      !/\d/.test(line1) ||
      !/[\p{L}]/u.test(line1) ||
      !landmark ||
      line1.length > 160 ||
      landmark.length > 90 ||
      !/^[1-9]\d{5}$/.test(pincode)
    )
      throw new Failure(422, 'invalid_address')
    const fields = line1 + ' ' + landmark
    if (risk.test(fields) || mask(fields) !== fields || /https?:|www\./i.test(fields))
      throw new Failure(422, 'unsafe_reply')
    if (!(await io.service(pincode))) throw new Failure(422, 'invalid_pin')
    event(c, 'PIN serviceable', now)
    payload = { line1, landmark, city: c.city, pincode }
  } else if (action === 'prepaid' && c.mode === 'COD') payload = { mode: 'prepaid' }
  else if (action === 'rto') payload = { reason: 'Customer confirmed return with desk' }
  else throw new Failure(422, 'disabled_action')
  reset(c)
  c.offer = { action, payload, fromDesk: true, version: crypto.randomUUID() }
  event(c, 'Desk requested confirmation · ' + actions[action], now)
  send(c, say(c, action, detail(c, payload)), now, 'ops')
}
