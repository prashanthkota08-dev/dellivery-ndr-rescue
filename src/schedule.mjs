// The pilot accepts calendar days in IST, today through +3, excluding Sundays.
export function ist(now = Date.now(), offset = 0) {
  return new Date(now + 19800000 + offset * 86400000).toISOString().slice(0, 10)
}
export const validDay = (date, now) =>
  typeof date === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  date >= ist(now) &&
  date <= ist(now, 3) &&
  Number.isFinite(Date.parse(date + 'T00:00Z')) &&
  new Date(date + 'T00:00Z').toISOString().slice(0, 10) === date &&
  new Date(date + 'T00:00Z').getUTCDay() !== 0

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const weekdays = [
  /\bsunday\b|रविवार|ஞாயிறு/,
  /\bmonday\b|सोमवार|திங்கள்/,
  /\btuesday\b|मंगलवार|செவ்வாய்/,
  /\bwednesday\b|बुधवार|புதன்/,
  /\bthursday\b|गुरुवार|வியாழன்/,
  /\bfriday\b|शुक्रवार|வெள்ளி/,
  /\bsaturday\b|शनिवार|சனி/,
]
function calendarDay(day, month, year, now) {
  const today = ist(now)
  const y = year
    ? Number(year)
    : Number(today.slice(0, 4)) + Number(today.slice(5, 7) === '12' && Number(month) === 1)
  return [
    y < 100 ? 2000 + y : y,
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-')
}
function resolveDays(text, now) {
  const days = new Set()
  const add = (n) => days.add(ist(now, n))
  const dow = new Date(ist(now) + 'T00:00Z').getUTCDay()
  for (const [i, pattern] of weekdays.entries()) if (pattern.test(text)) add((i - dow + 7) % 7)
  for (const [iso] of text.matchAll(/\b20\d\d-\d\d-\d\d\b/g)) days.add(iso)
  for (const [, d, m, y] of text.matchAll(
    /(?<![\d/-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?(?![\d/-])/g,
  ))
    days.add(calendarDay(d, m, y, now))
  for (const [, d, m, y] of text.matchAll(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:[ ,]+(20\d\d))?\b/g,
  ))
    days.add(calendarDay(d, months.indexOf(m.slice(0, 3)) + 1, y, now))
  if (/\bnext week|yesterday|last week|अगले हफ्ते|அடுத்த வாரம்/.test(text)) add(7)
  for (const [, n] of text.matchAll(/\b(?:in|after)\s+(\d+)\s+days?\b/g))
    add(Math.min(Number(n), 10))
  if (/\b(?:in|after) three days|तीन दिन बाद|3 din baad|மூன்று நாட்கள்/.test(text)) add(3)
  // Consume compound day names before testing their short forms.
  const rest = text.replace(
    /day after (?:tomorrow|tmrw)|\bparso+[nm]?\b|\bparsu\b|परसों|परसो|நாளை\s*மறு(?:நாள்)?|நாளைக்கு அடுத்த/g,
    () => {
      add(2)
      return ' '
    },
  )
  if (/\b(tom+or+ow|tmr+w?|tom|kal|kl|next day)\b|कल|நாளை|naalai/.test(rest)) add(1)
  if (/\b(today|tonight|aaj|aj|this (?:morning|evening|afternoon))\b|आज|இன்று/.test(rest)) add(0)
  return days
}

function resolveSlots(text) {
  const choices = new Set()
  if (/morning|mrng|suba+h?|saver[ea]|सुबह|सवेरे|காலை/.test(text)) choices.add('morning')
  if (/afternoon|noon|d[ou]p[ae]?h?a?r|दोपहर|மதிய/.test(text)) choices.add('afternoon')
  if (/evening|evng|tonight|sha+m|शाम|மாலை|சாயங்கால/.test(text)) choices.add('evening')
  let invalid = /midnight|\bnight\b|raat ko|रात में|நள்ளிரவு/.test(text)
  const times = new Set()
  for (const [, h, m, period] of text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/g)) {
    if (!period && !m) continue
    let hour = Number(h)
    if ((period && (hour < 1 || hour > 12)) || Number(m) > 59) {
      invalid = true
      continue
    }
    if (period) hour = (hour % 12) + (period === 'pm' ? 12 : 0)
    if (hour < 6 || hour > 21) {
      invalid = true
      continue
    }
    times.add(hour * 60 + Number(m || 0))
    choices.add(hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening')
  }
  return { slot: [...choices][0], ambiguous: invalid || times.size > 1 || choices.size > 1 }
}
export function schedule(text, now) {
  let s = text.toLowerCase().replace(/\s+/g, ' ')
  // Remove only explicitly rejected alternatives. A rejected field without
  // a replacement clears the corresponding value already in the draft.
  const positiveDay = s.replace(
    /(?:kal|aaj|parso)\s+(?:nahi|nhi|mat)\b|(?:कल|आज|परसों)\s+(?:नहीं|मत)|(?:இன்று|நாளை|நாளை மறுநாள்)\s+வேண்டாம்|(?:today|tomorrow)\s+(?:won't|doesn't|isn't|is not)\s+(?:work|possible|good|okay|ok|fine|available)|(?:not|except|can't|cannot|don't (?:deliver|come)|won't (?:be home|be available|work)) (?:on )?(?:today|tomorrow|the day after tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day)|(?:wasn't|was not|wasn't at|was not at|missed (?:your|the) call|was out|was away)\s+(?:home\s+|available\s+)?today/g,
    ' ',
  )
  const positiveSlot = positiveDay.replace(
    /(?:not|except|don't want|can't do) (?:the |in the )?(?:morning|evening|afternoon)|(?:subah|shaam|dopahar) (?:nahi|nhi)|(?:सुबह|शाम|दोपहर) नहीं|(?:காலை|மாலை|மதியம்) வேண்டாம்/g,
    ' ',
  )
  const days = resolveDays(positiveSlot, now)
  const { slot, ambiguous } = resolveSlots(positiveSlot)
  const unavailable =
    /(?:can(?:not|'t)|won't|unable to|not able to) (?:make it|receive|take delivery|accept delivery|be there)|(?:not|won't be) (?:free|at home|available)|(?:morning|afternoon|evening) (?:doesn't|won't) work|(?:mat aana|नहीं आना|வர வேண்டாம்)/.test(
      s,
    )
  const rejectDay = unavailable || days.size > 1 || (s !== positiveDay && !days.size)
  const rejectSlot = unavailable || ambiguous || (positiveSlot !== positiveDay && !slot)
  return { date: [...days][0], slot, rejectDay, rejectSlot }
}
