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
  if (/[\u0b80-\u0bff]|\b(?:naalai\w*|sa+yan?ka+lam|vaanga|anupunga|seri)\b/i.test(t)) return 'ta'
  if (/[\u0900-\u097f]/.test(t)) return 'hi'
  if (
    /\b(haan+|haanji|hanji|han|ji|kal|kl|aaj|parso+n?|suba?h|dop[ae]ha?r|sha+m|nahi|nhi|hai|karo|kya|tha|chahiye|bhej\w*|ghar|paas|karta|lunga|tum|bhai|karna|mujhe|mat|accha|batao|sahi|theek|thik|pakka|wapas|krdo|kar do)\b/i.test(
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
  /^(?:yes[ ,]+)?(?:that works for me|that sounds good|please go ahead|go ahead please|let's do it|book it please|confirm it|i confirm|yes i confirm|yes please proceed|ठीक है कर दो|(?:हाँ|हां|जी|ठीक है)[, ]+(?:पक्का |कन्फर्म )?(?:कर दो|कर देना|कर दीजिये|कर दीजिए)|(?:haan|ha|han|ji|theek hai)[, ]+(?:confirm |pakka )?(?:kar dena|krdo|kar dijiye)|seri|sari|(?:சரி|ஆம்)[, ]+(?:உறுதி|உறுதிப்படுத்துகிறேன்|செய்யவும்)|உறுதி)[\s,!।.]*$/iu.test(
    s,
  ) ||
  /^(?:yes|yep|yeah|yup|sure|done|absolutely|confirmed|confirm|go ahead|okay|ok|correct|sounds good|please do|do it|book it|that works|fine|perfect|right|y|haan+|haanji|hanji|ha|han|ji|sahi|bilkul|theek|thik|हाँ|हां|हा|जी|सही|ठीक|ஆம்|ஆமாம்|சரி|ஓகே)(?:[\s,!।.]+(?:please|yes|it|that|is|that's|correct|right|confirm(?:ed)?|go ahead|do it|do that|book it|reschedule it|go for it|send it|please do|proceed|ok|thanks|thank you|pakka|done|haan|haanji|bilkul|हाँ|हां|ஆம்|sure|fine|sahi|hai|ji|kar do|karo|bilkul|theek|thik|सही|है|जी|ठीक|करें|कर दीजिए|சரி|தான்|செய்யுங்கள்))*[\s,!।.]*$/iu.test(
    s,
  )
export const negative = (s) =>
  /^(no|nope|nah|wrong|incorrect|no thanks|no thank you|nahi|nhi|galat|नहीं|गलत|இல்லை|தவறு)[.! ,।]*$/i.test(
    s,
  )
// Confirmation that names an action must match the open proposal. For example,
// “yes, send a link” cannot authorise the return in the previous question.
export function accepts(s, action) {
  // Check action-specific words before the broad affirmative grammar.
  if (/\b(?:book|reschedule)\b/i.test(s)) return action === 'reattempt' && confirmed(s)
  if (/\bsend it\b(?! back)/i.test(s)) return action === 'prepaid' && confirmed(s)
  if (confirmed(s)) return true
  const clean = s
    .toLowerCase()
    .replace(/[.!।]+$/u, '')
    .replace(/[, ]+/g, ' ')
    .trim()
  if (action === 'address_update')
    return /^(?:yes (?:that is |that's |this is )?(?:the |my )?(?:(?:correct|right|new) address|address is (?:correct|right))|yes (?:please )?(?:update|use|save) (?:this|the|my) address|haan (?:address|pata) sahi hai|(?:हाँ|हां|जी) पता सही है|ஆம் முகவரி சரி)$/.test(
      clean,
    )
  if (action === 'prepaid')
    return /^(?:(?:yes|ok|sure) (?:please )?send (?:me )?(?:the )?(?:payment )?link|(?:haan|ji|han) link bhej (?:do|dena)|(?:हाँ|हां|जी) (?:लिंक )?भेज (?:दो|दीजिए)|(?:சரி|ஆம்) இணைப்பை அனுப்புங்கள்)$/.test(
      clean,
    )
  if (action === 'rto')
    return /^(?:yes (?:please )?(?:return it|send it back|cancel it)|(?:haan|ji) wapas bhej do|(?:हाँ|हां|जी) वापस भेज दो|(?:ஆம்|சரி) (?:திருப்பி )?அனுப்புங்கள்)$/.test(
      clean,
    )
  return false
}
export function intent(t) {
  if (
    /\b(?:idiot|stupid|hell\b|useless|shut up|fuck|asshole|bastard|bullshit|moron|bitch|haram|chuti|bakwa|bekaar|pagal|badtameez)|बेकार|पागल|बकवास|साला|बेवकूफ|பயனற்ற|முட்டாள்/i.test(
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
  if (
    /wrong (?:phone |mobile )?number|गलत नंबर|galat number|தவறான எண்|already (?:got|received|delivered|collected)|pehle hi mil|पहले ही मिल|ஏற்கனவே கிடை/i.test(
      t,
    )
  )
    return 'dispute'
  // Negative scope matters. Refusing a return means the customer still wants the order.
  if (
    /(?:do not|don't|dont|never)\s+(?:want|need|wish)\s+to\s+(?:return|cancel|send (?:this|it) back)|(?:upi|online|prepaid)\s+mat\b|(?:वापस|रद्द) नहीं करना|ரத்து செய்யாதீ/i.test(
      t,
    )
  )
    return 'reattempt'
  if (
    /(?:do not|don't|dont|never|please don't|not to)\s+(?:send|ship|take)\s+(?:(?:it|this|the (?:order|package|parcel))\s+)?back|(?:return|wap[ai]s|cancel)\s+(?:mat|nahi|nhi)\b|(?:वापस|रद्द)\s*(?:मत|नहीं)|திருப்பி\s*அனுப்ப\s*வேண்டாம்|ரத்து செய்ய வேண்டாம்/i.test(
      t,
    )
  )
    return 'reattempt'
  if (
    /(?:don't|do not|dont|no|not|won't|cannot|can't)\s+(?:(?:want|need|send|use|pay|me|a|any|the|to|by)\s+)*(?:(?:payment|upi)\s+)?(?:link|online|pre-?paid|upi)\b|(?:link|लिंक|இணைப்பு)\s*(?:nahi|nhi|mat|नहीं|मत|வேண்டாம்)/i.test(
      t,
    )
  )
    return 'reattempt'
  // Rejecting a payment method or time window is not refusing the parcel.
  if (/(?:இன்று|நாளை|நாளை மறுநாள்|காலை|மாலை|மதியம்)\s+வேண்டாம்/.test(t)) return 'reattempt'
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
export { ist, validDay, schedule } from './schedule.mjs'

// In a postal address "12/3 MG Road" and "B-12-7, Park Street" are house
// identifiers. Only remove the leading number for the calendar pass. A second
// date or delivery window must still trigger a review of the compound request.
export function addressForCalendar(t) {
  if (
    !/(?:\b(?:road|rd|street|st|lane|colony|nagar|block|apts|apartments|sector|marg|market|cross|layout|avenue|main)\b|रोड|गली|सड़क|सड़क|தெரு|சாலை)/i.test(
      t,
    )
  )
    return t
  return t.replace(
    /^\s*(?:(?:flat|door|house|plot|shop|unit|h\.?\s*no\.?|मकान|வீடு)\s*(?:(?:no\.?|number|नंबर|எண்)\s*)?)?(?:[a-z]-)?\d{1,3}[/-]\d{1,3}[a-z]?(?=[,.\s])/i,
    ' ',
  )
}
const trim = (s) => s.replace(/^[\s,.:;#-]+|[\s,.:;।-]+$/gu, '')
export function parseAddress(text, prior = {}) {
  const a = { ...prior }
  // Treat a correction as revocation of the old field, even if no replacement
  // has been supplied yet. A later "yes" must never restore the disputed value.
  const correction =
    /\b(?:wrong|incorrect|change|remove|not|invalid|different|galat|nahi|nhi|badlo)\b|गलत|नहीं|தவற|இல்லை/i.test(
      text,
    )
  const pins = /\b(?:pin(?:\s*code)?|postal code)\b|पिन|அஞ்சல்|பின்கோ/i
  const marks =
    /\b(?:landmark|near|next to|opposite|behind|ke paas)\b|के पास|पहचान|அருகில்|அடையாளம்/i
  if (
    prior.pincode &&
    /(?:not|wrong|incorrect|गलत)\s+\d{5,7}\b|\d{5,7}\s*(?:नहीं|nahi|wrong|இல்லை)/i.test(text)
  ) {
    delete a.pincode
    return a
  }
  if (correction && prior.pincode && pins.test(text)) {
    delete a.pincode
    if (!/\d{3}/.test(text)) return a
    text = text.replace(/(?:not|wrong|galat)\s*(?:pin(?:code)?)?[:\s-]*\d{5,7}\b/gi, '')
  }
  if (correction && prior.landmark && marks.test(text)) {
    delete a.landmark
    if (
      /(?:not|no longer)\s+(?:near|next to|opposite|behind)|(?:landmark|ke paas)\s+(?:is )?(?:wrong|incorrect|galat|nahi)|(?:wrong|incorrect|galat)\s+landmark|के पास नहीं|அருகில் இல்லை/i.test(
        text,
      )
    )
      return a
  }
  if (
    correction &&
    prior.line1 &&
    /(?:address|house|flat|street|building|मकान|पता|வீடு|முகவரி)/i.test(text) &&
    !pins.test(text) &&
    !marks.test(text)
  ) {
    delete a.line1
    if (!/\d/.test(text)) return a
  }
  // Local postal labels often group a six-digit Indian PIN as two triplets.
  text = text.replace(/(?<!\d)([1-9]\d{2})[ \u00a0]+(\d{3})(?!\d)/g, '$1$2')
  if ((text.match(/(?<!\d)\d{6}(?!\d)/g) || []).length > 1) {
    delete a.pincode
    return a
  }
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
    /(?:^|[,\s]+)(?:near(?:by)?|next to|beside|opposite|opp\.?|landmark(?: is| to)?|behind|पास में|अगला|அடையாளம்)(?:\s*[:=-]\s*|\s+)(.+)$/i,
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
