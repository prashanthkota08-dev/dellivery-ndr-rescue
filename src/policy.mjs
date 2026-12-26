export const standard = {
  languages: ['en', 'hi', 'hinglish', 'ta'],
  actions: ['reattempt', 'address_update', 'prepaid', 'rto'],
  tone: 'friendly',
}
export const brands = {
  Wakefit: { tone: 'formal' },
  'Lenskart Lite': { tone: 'formal', languages: ['en', 'hi', 'ta', 'hinglish'] },
  // Used by the demo and tests to exercise restrictions without inventing a pilot policy.
  'COD Demo': { actions: ['reattempt', 'address_update', 'rto'], languages: ['en', 'hi'] },
}
export function policy(brand) {
  return { ...standard, ...brands[brand] }
}
export const risk =
  /refund|discount|free (?:shipping|delivery)|cashback|rebate|voucher|coupon|money[- ]?back|free of cost|cash back|promo code|money back|waive|chhoot|muft|छूट|रिफ़ंड|रिफंड|वापसी का पैसा|मुफ्त|ரீஃபண்ட்|தள்ளுபடி|பணத்தைத் திருப்பி|இலவச|%/i
export function optOut(raw) {
  const s = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  return (
    /^(?:please )?(?:stop\b(?! wasting)|unsubscribe\b|opt[ -]?out\b|no more messages)/i.test(s) ||
    /\b(?:do not|don't|dont|never) (?:contact|text|message|send (?:me )?(?:any |more )*(?:messages?|texts?))\b|\bstop (?:messaging|texting|sending|contacting|messages?)\b/i.test(
      s,
    ) ||
    /(?:message|msg|sms)s? (?:bhejna )?(?:band (?:karo|kar do)|mat (?:karo|bhej))|(?:मैसेज|संदेश) (?:भेजना )?(?:बंद|मत)|நிறுத்து|செய்தி அனுப்ப வேண்டாம்/i.test(
      s,
    )
  )
}
export function mask(s) {
  return s
    .replace(/(?:\+?91[ -]?)?(?:\d[ -]?){10,12}(?!\d)/g, '[phone]')
    .replace(/[\w.+-]+@[\w.-]+/g, '[contact]')
}
