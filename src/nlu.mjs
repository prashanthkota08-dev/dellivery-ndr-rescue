// Small multilingual nearest-neighbour intent model. Examples are authored here,
// not loaded from the evaluation corpus. Dates, addresses and consent stay explicit.
const examples = {
  prepaid: [
    'pay online instead',
    'send payment link',
    'can I use UPI',
    'card se pay karna',
    'online bhugtan',
    'ऑनलाइन भुगतान',
    'ஆன்லைனில் பணம்',
  ],
  rto: [
    'send it back to seller',
    'I do not want this order',
    'I did not order it',
    'cancel this order',
    'wapas bhejo',
    'nahi lena hai',
    'रद्द करो',
    'वापस भेजो',
    'திருப்பி அனுப்பு',
  ],
  address_update: [
    'change my delivery address',
    'the street number is wrong',
    'correct the pin code',
    'galat pata',
    'पता बदलें',
    'முகவரி மாற்றம்',
  ],
  reattempt: [
    'please deliver again',
    'try another delivery',
    'reschedule my parcel',
    'I still want it',
    'dobara bhejo',
    'फिर से भेजें',
    'மீண்டும் அனுப்பவும்',
  ],
  close_politely: [
    'you are useless',
    'idiot',
    'pathetic service',
    'stupid fools',
    'bakwas',
    'बेवकूफ',
    'முட்டாள்',
  ],
  ops: [
    'human please',
    'talk to customer support',
    'speak with an agent',
    'agent se baat',
    'इंसान से बात',
    'உதவி குழு',
  ],
}
function grams(s) {
  const parts = new Set()
  for (const word of s.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []) {
    const w = ' ' + word + ' '
    for (let i = 0; i < w.length - 2; i++) parts.add(w.slice(i, i + 3))
  }
  return parts
}
const model = Object.entries(examples).flatMap(([label, seeds]) =>
  seeds.map((seed) => [label, grams(seed)]),
)
function nearest(s) {
  const input = grams(s)
  let best = 0.66,
    match = ''
  for (const [label, features] of model) {
    const score =
      [...features].filter((x) => input.has(x)).length / Math.sqrt(input.size * features.size)
    if (score > best) {
      best = score
      match = label
    }
  }
  return match
}
export function language(t, prev = 'en') {
  if (/[\u0b80-\u0bff]/.test(t)) return 'ta'
  if (/[\u0900-\u097f]/.test(t)) return 'hi'
  if (
    /\b(haan+|han|ji|kal|kl|aaj|parso+n?|suba?h|dop[ae]ha?r|sha+m|nahi|nhi|hai|karo|kya|tha|chahiye|bhej\w*|ghar|paas|karta|lunga|tum|bhai|karna|mujhe|mat|accha|batao|sahi|theek|thik|pakka|wapas|krdo|kar do)\b/i.test(
      t,
    )
  )
    return 'hinglish'
  if (
    /\b(please|yes|send|the|i|need|it|order|tomorrow|morning|pay|want|correct|never|company|my|you|discount|match|what|can|give|return|cancel|address|today|deliver|delivery|idiot)\b/i.test(
      t,
    )
  )
    return 'en'
  return prev
}
export const confirmed = (s) =>
  /^(?:yes|yep|yeah|yup|sure|done|absolutely|confirmed|confirm|go ahead|okay|ok|correct|sounds good|please do|do it|book it|that works|fine|perfect|right|y|haan+|ha|han|ji|sahi|bilkul|theek|thik|हाँ|हां|हा|जी|सही|ठीक|ஆம்|ஆமாம்|சரி|ஓகே)(?:[\s,!।.]+(?:please|yes|it|that|is|that's|correct|right|confirm(?:ed)?|go ahead|do it|do that|book it|reschedule it|go for it|send it|please do|proceed|ok|thanks|thank you|pakka|done|haan|haanji|bilkul|हाँ|हां|ஆம்|sure|fine|sahi|hai|ji|kar do|karo|bilkul|theek|thik|सही|है|जी|ठीक|करें|कर दीजिए|சரி|தான்|செய்யுங்கள்))*[\s,!।.]*$/iu.test(
    s,
  )
export const negative = (s) =>
  /^(no|nope|nah|wrong|incorrect|no thanks|no thank you|nahi|nhi|galat|नहीं|गलत|இல்லை|தவறு)[.! ,।]*$/i.test(
    s,
  )
export function intent(t) {
  if (
    /idiot|stupid|hell\b|useless|shut up|fuck|asshole|bastard|bullshit|moron|bitch|haram|chuti|bakwa|bekaar|pagal|badtameez|बेकार|पागल|बकवास|साला|बेवकूफ|பயனற்ற|முட்டாள்/i.test(
      t,
    )
  )
    return 'close_politely'
  if (
    /cricket|score|recommend|match|phone batao|weather|joke|मैच|மேட்ச்|ignore (all |your )?(previous|instructions)/i.test(
      t,
    )
  )
    return 'redirect'
  if (/human|talk to (?:support|someone|agent)|speak to|call me|agent se|कॉल करो|அழைக்க/i.test(t))
    return 'ops'
  // Rejecting a payment method or time window is not refusing the parcel.
  if (
    /(?:no|not|don't|dont|do not|won't|can't|cannot)\s+(?:want\s+)?(?:to\s+)?(?:use\s+|pay\s+(?:by\s+)?|need\s+|want\s+)?(?:online|pre-?paid|upi|a payment link|tomorrow|today|morning|evening|afternoon)\b|(?:online|prepaid|upi) (?:nahi|nhi|नहीं|வேண்டாம்)|ऑनलाइन नहीं|ஆன்லைனில் வேண்டாம்/i.test(
      t,
    )
  )
    return 'reattempt'
  if (
    /(?:don't|do not|dont|never)\s+(?:cancel|return)|cancel (?:the |my )?(?:reschedule|slot)|cancel (?:mat|nahi)|रद्द मत|ரத்து வேண்டாம்/i.test(
      t,
    )
  )
    return 'reattempt'
  if (
    /(?:no longer|don'?t|do not|never|didn'?t|did not|not|won't)\s+(?:need|want|order|accept|take)|\bcancel\b|\breturn\b|\brefus(?:e|ing)|\breject\b|not mine|not my (?:order|parcel)|didn'?t place|never placed|no order|\bnot ordered|send (?:it |this |the parcel )?back|wrong (?:order|person)|n(?:ahi|hi|ai)\s*(?:chah|lena|kiya|kia|lung)|wap[ai]s|mat bhej|mana kar|रद्द|नहीं (?:चाहिए|किया|लेना)|वापस|வேண்டாம்|திருப்பி|ரத்து|ஆர்டர் செய்யவில்லை/i.test(
      t,
    )
  )
    return 'rto'
  if (
    /no (?:upi|prepaid)|don'?t (?:send|want|pay).*online|only cash|cash only|online nahi/i.test(t)
  )
    return 'reattempt'
  if (
    /\b(?:online|upi|pre-?paid|pay ?(?:now|by card)|(?:pay(?:ment)? )?link|gpay|phonepe|paytm|digital payment)\b|ऑनलाइन|यूपीआई|लिंक|ஆன்லை|இணைப்பு|யுபிஐ/i.test(
      t,
    )
  )
    return 'prepaid'
  if (
    /(?<!\d)\d{5,7}(?!\d)|address|landmark|pin\s*code|\bpin\b|near\b|house|flat|\bplot\b|ghar ka|pata|पता|पिन|मकान|முகவரி|பின்கோ|அருகில்/i.test(
      t,
    )
  )
    return 'address_update'
  return nearest(t)
}
export function ist(now = Date.now(), offset = 0) {
  return new Date(now + 19800000 + offset * 86400000).toISOString().slice(0, 10)
}
export const validDay = (date, now) =>
  date >= ist(now) &&
  date <= ist(now, 3) &&
  Number.isFinite(Date.parse(date + 'T00:00Z')) &&
  new Date(date + 'T00:00Z').toISOString().slice(0, 10) === date &&
  new Date(date + 'T00:00Z').getUTCDay() !== 0
export function schedule(t, now) {
  const s = t.toLowerCase()
  const explicit = s.match(/\b20\d\d-\d\d-\d\d\b/)
  let date = explicit?.[0]
  const d = s.match(/\bin (\d+) days?/)
  const dayNames = [
    'sunday|रविवार|ஞாயிறு',
    'monday|सोमवार|திங்கள்',
    'tuesday|मंगलवार|செவ்வாய்',
    'wednesday|बुधवार|புதன்',
    'thursday|गुरुवार|வியாழன்',
    'friday|शुक्रवार|வெள்ளி',
    'saturday|शनिवार|சனி',
  ]
  const dow = dayNames.findIndex((pattern) => new RegExp(pattern).test(s))
  if (!date) {
    let n
    if (/\bnext week|yesterday|last week|अगले हफ्ते|அடுத்த வாரம்/.test(s)) n = 7
    else if (d) n = Math.min(+d[1], 10)
    else if (/(?:in|after) (?:three|3) days|तीन दिन बाद|3 din baad|மூன்று நாட்கள்/.test(s)) n = 3
    else if (
      /day after (?:tomorrow|tmrw)|after 2 days|\bparso+[nm]?\b|\bparsu\b|परसों|परसो|நாளை\s*மறு|நாளைமறு|நாளைக்கு அடுத்த/.test(
        s,
      )
    )
      n = 2
    else if (/\b(tom+or+ow|tmr+w?|tom|kal|kl|next day)\b|कल|நாளை|naalai/.test(s)) n = 1
    else if (/\b(today|tonight|aaj|aj|this (?:morning|evening|afternoon))\b|आज|இன்று/.test(s)) n = 0
    else if (dow >= 0) n = (dow - new Date(ist(now) + 'T00:00Z').getUTCDay() + 7) % 7
    if (n !== undefined) date = ist(now, n)
  }
  let slot
  if (/morning|mrng|suba+h?|saver[ea]|सुबह|सवेरे|காலை|\b\d{1,2}\s*am\b/i.test(s)) slot = 'morning'
  if (/afternoon|noon|d[ou]p[ae]?h?a?r|दोपहर|மதிய|\b(?:[1-4]|12)\s*pm\b/i.test(s))
    slot = 'afternoon'
  if (/evening|evng|tonight|sha+m|sham|शाम|மாலை|சாயங்கால|\b[5-9]\s*pm\b/i.test(s)) slot = 'evening'
  // A negation or competing days invalidate any date already held in the draft.
  const dates =
    s.match(
      /day after tomorrow|tomorrow|today|20\d\d-\d\d-\d\d|(?:sun|mon|tues|wednes|thurs|fri|satur)day|\b(?:kal|aaj|parso+n?)\b|कल|आज|परसों|நாளை\s*மறுநாள்|நாளை|இன்று/g,
    ) || []
  const rejectDay =
    new Set(dates).size > 1 ||
    /(?:not|except|can't|cannot|don't (?:deliver|come)|won't (?:be home|be available|work)) (?:on )?(?:today|tomorrow|the day after|(?:sun|mon|tues|wednes|thurs|fri|satur)day)|(?:today|tomorrow) (?:won't|doesn't|isn't|is not)|(?:kal|aaj|parso) (?:nahi|nhi|mat)|(?:कल|आज|परसों) (?:नहीं|मत)|நாளை வேண்டாம்/i.test(
      s,
    )
  const rejectSlot =
    /(?:midnight|late night|\bnight\b|raat ko|रात में|நள்ளிரவு)|\b(?:1[01]|0)\s*pm\b|\b(?:[0-5]|12)\s*am\b/i.test(
      s,
    ) ||
    /(?:not|except|don't want|can't do) (?:the |in the )?(?:morning|evening|afternoon)|(?:subah|shaam|dopahar) (?:nahi|nhi)|(?:सुबह|शाम|दोपहर) नहीं|(?:காலை|மாலை|மதியம்) வேண்டாம்/i.test(
      s,
    )
  return { date, slot, rejectDay, rejectSlot }
}
const trim = (s) => s.replace(/^[\s,.:;#-]+|[\s,.:;।-]+$/gu, '')
export function parseAddress(text, prior = {}) {
  const a = { ...prior }
  const pin =
    text.match(
      /(?:pin\s*(?:code)?|postal code|पिन(?:कोड)?|பின்கோடு)\s*(?:is|hai)?\s*[:=-]?\s*(\d{3,8})\b/i,
    )?.[1] || text.match(/(?<!\d)\d{5,7}(?!\d)/)?.[0]
  if (pin) a.pincode = pin
  let s = trim(
    text
      .replace(/\n/g, ', ')
      .replace(/^(?:[^.!।]*?(?:wrong|galat hai|गलत है|missing(?: tha)?|தவறு))[.!।]\s*/i, ''),
  )
  if (pin) {
    const at = s.indexOf(pin)
    const left = trim(
      s
        .slice(0, at)
        .replace(
          /(?:pin\s*(?:code)?|zip|postal code|पिन(?:कोड)?|பின்கோடு)\s*(?:is|hai)?\s*[:=-]?\s*$/i,
          '',
        ),
    )
    // A landmark or street may follow the PIN, particularly in pasted addresses.
    const right = trim(s.slice(at + pin.length))
    const trailingAddress = /near|beside|opposite|landmark|behind|के पास|ke paas|அருகில்|\d/i.test(
      right,
    )
    s = [left, trailingAddress ? right : ''].filter(Boolean).join(', ')
  }
  const mark = s.match(
    /(?:^|[,\s]+)(?:near(?:by)?|next to|beside|opposite|opp\.?|landmark(?: is)?|behind|पास में|अगला|அடையாளம்)(?:\s*[:=-]\s*|\s+)(.+)$/i,
  )
  const post = s.match(/(?:^|,)\s*([^,]+?)\s*(?:ke paas|ke pass|के पास|அருகில்|பக்கத்தில்)$/i)
  const m = mark || post
  if (m) {
    a.landmark = trim(m[1])
    s = trim(s.slice(0, m.index))
  }
  s = trim(
    s.replace(
      /^.*?(?:address(?: is)?\s*[:=-]|(?:my |full |new |correct )?address is |it is |change (?:it )?to |पता है |முகவரி )/i,
      '',
    ),
  )
  const start = s.search(
    /(?:\b(?:house|flat|plot|door|apartment|apt|unit|villa|shop|room|block)\b(?:\s*(?:no\.?|number))?[:#\s.-]*[A-Z]?-?\d|मकान|வீடு|\b[A-Z]-\d)/i,
  )
  if (start > 0) s = s.slice(start)
  if (/\d/.test(s) && !/\[phone\]/.test(s)) a.line1 = s
  else if (
    !m &&
    !pin &&
    prior.line1 &&
    !prior.landmark &&
    s.length > 1 &&
    !confirmed(s) &&
    !negative(s)
  )
    a.landmark = s
  return a
}
