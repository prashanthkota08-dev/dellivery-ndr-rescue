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
    /(?:^|[,;.!।]\s*|\b(?:please|pls|kindly)\s+)(?:stop|unsubscribe|opt[ -]?out)[\s.!।,]*$/i.test(
      s,
    ) ||
    /^(?:(?:please|kindly|pls|plz)[ ,]+)?(?:stop\b(?! wasting)|unsubscribe\b|opt[ -]?out\b|no more messages)/i.test(
      s,
    ) ||
    /(?:msg|sms|whatsapp|message)s?\s+(?:nahi|nhi|nai)\s+(?:chahi|kar|bhej)|(?:मैसेज|संदेश|मेसेज)\s+(?:न |नहीं |नहीं चाहिए)|(?:மெசேஜ்|செய்தி|குறுஞ்செய்தி)\s*(?:வேண்டாம்|அனுப்பாதீ|அனுப்ப வேண்டாம்)|\b(?:please|kindly|pls)\s+(?:unsubscribe|opt me out)\b/i.test(
      s,
    ) ||
    /\b(?:do not|don't|dont|never) (?:contact|text|message|send (?:me )?(?:any |more )*(?:messages?|texts?))\b|\bstop (?:messaging|texting|sending|contacting|messages?)\b/i.test(
      s,
    ) ||
    /(?:message|msg|sms|whatsapp)s? (?:bhejna )?(?:band (?:karo|kar do)|mat (?:kar|bhej))|(?:मैसेज|संदेश|मेसेज) (?:भेजना )?(?:बंद|मत)|நிறுத்து|செய்தி அனுப்ப வேண்டாம்/i.test(
      s,
    )
  )
}
export function digits(s) {
  // Devanagari, Tamil and full-width digits need the same PIN and masking rules.
  return s.replace(/[०-९௦-௯０-９]/gu, (ch) =>
    String(ch.charCodeAt(0) - (ch >= '０' ? 0xff10 : ch >= '௦' ? 0xbe6 : 0x966)),
  )
}
export function customerText(text) {
  return mask(
    text
      .trim()
      .normalize('NFC')
      .replace(/[’‘]/g, "'")
      .replace(/[\u200B-\u200D\uFEFF]/g, ''),
  ).trim()
}
export function mask(s) {
  return digits(s)
    .replace(secretRequest, '[private code]')
    .replace(/(?:\+?91[ .()-]?)?(?:\d[ .()-]{0,3}){9,11}\d(?!\d)/g, '[phone]')
    .replace(/[\w.+-]+@[\w.-]+/g, '[contact]')
}

// A payment PIN or OTP is never a postal field. Discard the entire turn,
// including any digits before the label, before it enters chat history.
const secretRequest =
  /^[\s\S]*(?:\b(?:otp|otps|cvv|password|passcode|one[- ]time (?:password|code)|(?:upi|atm|card|bank|payment)[ -]?(?:pin|code))\b|ओटीपी|ओ टी पी|यूपीआई पिन|ஓடிபி|ஒருமுறை கடவுச்சொல்)[\s\S]*$/i
