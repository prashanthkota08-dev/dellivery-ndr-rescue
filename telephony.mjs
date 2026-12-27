// Optional Node-only adapter. Never imported by the public demo Worker.
import { Failure } from './src/tms.mjs'
import { voiceCopy } from './src/voice.mjs'

export async function configureVoice(env, db, testClient) {
  if (env.ENABLE_PHONE !== '1') return null
  const {
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: token,
    VOICE_ORIGIN: origin,
    VOICE_FROM: from,
    VOICE_TO: to,
    VOICE_CONSENT_AWB: awb,
  } = env
  if (
    !env.TMS_API_KEY ||
    !env.OPS_TOKEN ||
    !sid ||
    !token ||
    !/^https:\/\/[a-z0-9.-]+$/i.test(origin || '') ||
    !awb ||
    !/^\+[1-9]\d{7,14}$/.test(from || '') ||
    !/^\+91[6-9]\d{9}$/.test(to || '') ||
    from === to
  )
    throw new Error('Incomplete voice configuration. See docs/voice.md.')
  const { default: twilio } = await import('twilio')
  const client = testClient || twilio(sid, token, { autoRetry: false, timeout: 7000 })
  const url = (ref, phase) => origin + '/api/voice/' + ref + '/' + phase
  const xml = (twiml) =>
    new Response(twiml.toString(), {
      headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  return {
    async allowed(c) {
      return (
        c.key === env.TMS_API_KEY &&
        c.awb === awb &&
        c.contact === (await db.identify(c.scope, to.slice(-10)))
      )
    },
    async dial(ref) {
      const call = await client.calls.create({
        from,
        to,
        url: url(ref, 'answer'),
        method: 'POST',
        timeout: 25,
        statusCallback: url(ref, 'finished'),
        statusCallbackMethod: 'POST',
        statusCallbackEvent: ['completed'],
        timeLimit: 75,
      })
      return call.sid
    },
    hangup(callSid, connected) {
      return client.calls(callSid).update({ status: connected ? 'completed' : 'canceled' })
    },
    async callback(req, ref, phase, apply) {
      if (
        req.method !== 'POST' ||
        !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
      )
        throw new Failure(405, 'method')
      const params = new URLSearchParams(await req.text())
      const body = Object.fromEntries(params)
      const signature = req.headers.get('x-twilio-signature') || ''
      if (
        !signature ||
        params.size !== Object.keys(body).length ||
        body.AccountSid !== sid ||
        !body.CallSid ||
        !twilio.validateRequest(token, signature, url(ref, phase), body)
      )
        throw new Failure(403, 'invalid_signature')
      const twiml = new twilio.twiml.VoiceResponse()
      const key = phase === 'input' ? body.Digits : phase
      if (phase === 'input' && !['1', '2', '9'].includes(key)) {
        twiml.hangup()
        return xml(twiml)
      }
      const result = await apply(body.CallSid, key)
      if (result && phase === 'answer') {
        const menu = twiml.gather({
          input: 'dtmf',
          numDigits: 1,
          timeout: 8,
          method: 'POST',
          action: url(ref, 'input'),
        })
        // Only send the generic menu. Never read out order details or request an OTP.
        const { locale, script } = voiceCopy(result.lang)
        const voice = {
          'hi-IN': 'Google.hi-IN-Standard-E',
          'ta-IN': 'Google.ta-IN-Chirp3-HD-Aoede',
          'en-IN': 'Polly.Aditi',
        }[locale]
        menu.say({ voice, language: locale }, script.replace(/^Dellivery/, 'Delivery'))
      }
      twiml.hangup()
      return xml(twiml)
    },
  }
}
