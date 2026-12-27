import { event } from './agent.mjs'
import { say } from './copy.mjs'
import { Failure } from './tms.mjs'

// An IVR key routes the conversation. It never confirms a delivery change.
const scripts = {
  en: [
    'Dellivery automated call. Press 1 to continue in chat, 2 for the delivery team or 9 to stop all contact.',
    'Continue in chat',
    'Ask the team',
    'Stop contact',
    'Answer',
    'Decline',
    'Incoming voice call',
    'End call',
    'Replay',
  ],
  hi: [
    'डेलिवरी की स्वचालित कॉल। चैट के लिए एक, टीम से मदद के लिए दो या संपर्क बंद करने के लिए नौ दबाएँ।',
    'चैट में जारी रखें',
    'टीम से मदद लें',
    'संपर्क रोकें',
    'उठाएँ',
    'अस्वीकार करें',
    'वॉइस कॉल आ रही है',
    'कॉल काटें',
    'फिर सुनें',
  ],
  hinglish: [
    'डेलिवरी की ऑटोमेटेड कॉल। चैट के लिए वन, टीम की हेल्प के लिए टू, या कॉन्टैक्ट बंद करने के लिए नाइन दबाएँ।',
    'Chat mein chalein',
    'Team se help',
    'Contact band karein',
    'Uthayein',
    'Decline',
    'Voice call aa rahi hai',
    'Call kaatein',
    'Phir sunein',
  ],
  ta: [
    'டெல்லிவரியின் தானியங்கி அழைப்பு. உரையாட ஒன்றை, உதவி பெற இரண்டை, தொடர்பை நிறுத்த ஒன்பதை அழுத்தவும்.',
    'அரட்டையைத் தொடர',
    'உதவி பெற',
    'தொடர்பை நிறுத்த',
    'ஏற்க',
    'நிராகரிக்க',
    'குரல் அழைப்பு',
    'அழைப்பை முடிக்க',
    'மீண்டும் கேட்க',
  ],
}
export function voiceCopy(lang) {
  const [script, chat, team, stop, answer, decline, incoming, end, replay] =
    scripts[lang] || scripts.en
  return {
    script,
    chat,
    team,
    stop,
    answer,
    decline,
    incoming,
    end,
    replay,
    locale: { hi: 'hi-IN', hinglish: 'hi-IN', ta: 'ta-IN' }[lang] || 'en-IN',
  }
}
export function voiceView(c, customer = false) {
  const v = c.voice
  if (
    !v ||
    (customer &&
      (c.stopped || v.channel !== 'browser' || !['ringing', 'connected'].includes(v.status)))
  )
    return
  return {
    channel: v.channel,
    status: v.status,
    at: v.at,
    expires: v.expires,
    ...(customer ? { ...voiceCopy(c.lang), fallback: scripts.en[0] } : {}),
  }
}
export function planVoice(c, channel) {
  if (c.state !== 'waiting' || c.stopped) return
  c.voice = { channel, status: 'planned', at: c.reviewAt }
  event(
    c,
    'One voice call enabled · ' + (channel === 'browser' ? 'browser demo' : 'consented phone'),
    c.created,
  )
}
function status(c, value, now, ttl) {
  c.voice.status = value
  c.voice.expires = ttl ? now + ttl : null
  event(c, 'Voice · ' + value.replaceAll('_', ' '), now)
}
export async function advanceVoice(c, db, provider, mayDial, now = Date.now()) {
  const v = c.voice
  if (!v || (!v.expires && v.status !== 'planned')) return
  const blocked =
    c.stopped ||
    c.replied ||
    c.pending ||
    c.resolved ||
    !(c.state === 'waiting' || (c.state === 'review' && c.intent === 'no_reply'))
  if (blocked || (v.expires && now >= v.expires)) {
    const wasConnected = v.status === 'connected'
    status(c, blocked ? 'cancelled' : 'no_answer', now)
    // Suppression takes effect locally before any best-effort hang-up.
    if (v.sid && provider) {
      await db.save(c)
      try {
        await provider.hangup(v.sid, wasConnected)
      } catch {
        event(c, 'Voice · check call termination with provider')
      }
    }
    return
  }
  if (v.status !== 'planned' || !c.reminded || now < v.at || c.state !== 'review') return
  if (now - v.at > 120000) return status(c, 'missed_window', now)
  if (v.channel === 'browser') return status(c, 'ringing', now, 60000)
  if (!mayDial) return
  if (!provider || !(await provider.allowed(c))) return status(c, 'blocked', now)
  // Claim durably before dispatch. A network loss may mask a successful call.
  // Never auto-redial an uncertain attempt. The case stays with the desk.
  v.ref = crypto.randomUUID()
  const consent = await db.identify(c.scope, c.contact, c.awb, 'voice')
  const claim = await db.sql(
    'INSERT OR IGNORE INTO kv VALUES(?,?) RETURNING k',
    'voice-consent:' + consent,
    v.ref,
  )
  if (!claim.length) return status(c, 'already_attempted', now)
  status(c, 'dialling', now, 90000)
  await db.put('voice:' + v.ref, c.id)
  await db.save(c)
  if (await db.get('stop:' + c.contact)) return status(c, 'cancelled', now)
  try {
    v.sid = await provider.dial(v.ref)
    status(c, 'submitted', Date.now(), 90000)
  } catch {
    status(c, 'unverified', Date.now())
  }
}

export function voiceInput(c, key, now = Date.now()) {
  const v = c.voice
  if (
    !v ||
    c.stopped ||
    c.replied ||
    c.state !== 'review' ||
    c.intent !== 'no_reply' ||
    !v.expires ||
    v.expires <= now
  )
    throw new Failure(409, 'call_ended')
  if (key === 'answer' && ['ringing', 'submitted'].includes(v.status)) {
    status(c, 'connected', now, 90000)
    return
  }
  if (key === 'hangup') return status(c, v.status === 'connected' ? 'ended' : 'declined', now)
  if (key === 'finished') return status(c, v.status === 'connected' ? 'ended' : 'no_answer', now)
  if (v.status !== 'connected' || !['1', '2', '9'].includes(key))
    throw new Failure(409, 'invalid_key')
  if (key === '9') return status(c, 'opted_out', now)
  const chat = key === '1'
  status(c, chat ? 'chat_requested' : 'team_requested', now)
  c.replied = true
  c.intent = chat ? 'chat' : 'ops'
  c.state = chat ? 'active' : 'review'
  const text = say(c, chat ? (c.phase === 'address_update' ? 'address' : 'redirect') : 'ops')
  c.messages.push({ text, at: now, role: 'agent' })
  event(c, chat ? 'Chat resumed by voice keypad' : 'Customer requested desk help by voice', now)
}
