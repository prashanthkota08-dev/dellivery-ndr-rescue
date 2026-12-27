const icons = await (await fetch('/icons.json')).json()
const $ = (id) => document.getElementById(id)
const set = (id, s) => {
  const el = $(id)
  if (el && el.innerHTML !== s) el.innerHTML = s
}
const escapeHtml = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (v) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[v],
  )
const h = escapeHtml
const ic = (name) => icons[name] || ''
const reasons = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  ADDRESS_ISSUE: 'Address issue',
  COD_NOT_READY: 'COD not ready',
  FUTURE_DELIVERY_REQUESTED: 'Future delivery',
  CUSTOMER_REFUSED: 'Customer refused',
}
const languages = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்', hinglish: 'Hinglish' }
const statuses = {
  confirm: 'Confirming',
  active: 'In progress',
  waiting: 'Awaiting reply',
  review: 'Needs review',
  referred: 'Referred to dispatch',
  human: 'With operator',
  rescued: 'Rescued',
  returned: 'Returned',
  opted_out: 'Opted out',
  closed: 'Closed',
}
const actions = {
  reattempt: 'Re-attempt scheduled',
  prepaid: 'Payment link sent',
  address_update: 'Address updated',
  rto: 'Return confirmed',
}
const label = (key, dict) => h(dict[key] || key)
const clock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
const time = (t) => clock.format(t).toUpperCase()
const date = (t) =>
  new Date(t).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
const rel = (t) => {
  const min = Math.max(0, Math.floor((Date.now() - t) / 60000))
  return min < 1
    ? 'Now'
    : min < 60
      ? min + 'm'
      : min < 1440
        ? Math.floor(min / 60) + 'h'
        : Math.floor(min / 1440) + 'd'
}
const price = (n) => '₹' + Number(n).toLocaleString('en-IN')
const duration = (ms) =>
  ms == null
    ? '—'
    : ms < 60000
      ? Math.round(ms / 1000) + 's'
      : ms < 3600000
        ? Math.round(ms / 60000) + 'm'
        : Math.floor(ms / 3600000) + 'h ' + Math.floor((ms / 60000) % 60) + 'm'
const badge = (s) => `<span class="badge ${s}">${label(s, statuses)}</span>`
const avatar = (name) =>
  `<span class="avatar color${name.charCodeAt(0) % 6}">${h(
    name
      .split(' ')
      .slice(0, 2)
      .map((x) => x[0])
      .join(''),
  )}</span>`
let sandboxKey = '',
  visitor = false,
  canConnect = false
let token = sessionStorage.opsToken || ''
const desk = (localStorage.rescueDesk ||= crypto.randomUUID())
let rows = [],
  current,
  selected = '',
  demo = false,
  tab = 'inbox',
  filter = 'all',
  query = '',
  reason = '',
  brand = '',
  lang = '',
  timer,
  busy = false,
  latest = '',
  lastThread = '',
  version = 0
const customer = location.hash.startsWith('#chat/') ? location.hash.slice(6) : ''
const toast = (msg) => {
  set('toast', h(msg))
  clearTimeout(timer)
  timer = setTimeout(() => set('toast', ''), 4000)
}
async function api(path, data) {
  const response = await fetch('/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      'x-desk-id': desk,
      ...(sandboxKey && !customer ? { 'x-tms-key': sandboxKey } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  const json = await response.json()
  if (!response.ok) throw Error(json.error || 'connection_failed')
  return json
}
const closed = (c) => ['rescued', 'returned', 'closed', 'opted_out', 'referred'].includes(c.state)
const priority = (x) => (x.incident ? 0 : x.pending ? 1 : x.lateReply ? 2 : 3)
const queueLabel = (x) =>
  x.incident
    ? 'Disputed update'
    : x.pending
      ? 'Receipt pending'
      : x.state === 'review' && x.lateReply
        ? 'Late reply'
        : x.scan
          ? x.scan.result === 'delivered'
            ? 'Delivered'
            : 'Returned to origin'
          : ''
function stats(items) {
  const times = items
    .filter((x) => x.resolved)
    .map((x) => x.resolved - x.created)
    .sort((a, b) => a - b)
  const n = times.length,
    contacts = items.filter((x) => x.contacted).length,
    count = items.filter(
      (x) =>
        !x.incident &&
        x.scan?.result !== 'rto' &&
        ['reattempt', 'address_update', 'prepaid'].includes(x.action),
    ).length
  return {
    contacts,
    n,
    count,
    rate: contacts ? Math.round((100 * count) / contacts) : 0,
    median: n ? (times[(n - 1) >> 1] + times[n >> 1]) / 2 : null,
  }
}
function metrics() {
  const s = stats(rows)
  const fields = [
    ['MessagesSquare', 'Contacted', s.contacts, 'Shipments with an outbound message'],
    ['CircleCheckBig', 'Resolved', s.n, 'Confirmed updates, including returns'],
    [
      'PackageCheck',
      'Rescue rate',
      s.rate + '%',
      'Confirmed rescues divided by shipments contacted',
    ],
    [
      'Clock3',
      'Median resolution',
      duration(s.median),
      'From the first message to a confirmed TMS update',
    ],
  ]
  return fields
    .map(
      ([icon, name, value, desc], i) =>
        `<section title="${desc}"><span class="metricIcon m${i}">${ic(icon)}</span><div><div>${name}</div><strong>${value}</strong></div></section>`,
    )
    .join('')
}
function shell() {
  set(
    'root',
    `<header><div class="top"><div class="identity"><b>DELLI<span>V</span>ERY<i></i></b><span class="product">NDR Rescue</span></div>
 <nav><button data-do="inbox">${ic('Inbox')}Inbox</button><button data-do="insights">${ic('ChartNoAxesCombined')}Insights</button></nav>
 <div class="account"><span id="online"><i></i> Live</span><span class="profile" title="Operations desk">OP</span></div></div></header>
 <main><div class="title"><h1 id="title">Rescue inbox</h1><div class="tools"><button id="mode" data-do="connect"></button><button class="outline iconBtn" title="Refresh" aria-label="Refresh" data-do="refresh">${ic('RefreshCw')}</button><button class="primary" data-do="new" id="new"></button></div></div>
 <div class="metrics" id="metrics"></div>
 <div class="desk" id="desk">
 <aside class="queue"><div class="queueTop"><div class="searchRow"><label class="search">${ic('Search')}<input placeholder="Search name or AWB" id="search" aria-label="Search name or AWB"></label><button id="filter" class="outline iconBtn" aria-label="Filters" title="Filter shipments" data-do="filters">${ic('SlidersHorizontal')}</button></div>
 <div id="chips"></div></div><div id="list"></div></aside>
 <section class="chat" id="chat"></section>
 <aside class="details" id="details"></aside>
 </div><div id="insights" hidden></div></main>`,
  )
  $('search').oninput = (e) => {
    query = e.target.value
    renderList(true)
  }
}
function renderList(selectFirst = false) {
  const matches = rows.filter(
    (x) =>
      (!brand || x.brand === brand) &&
      (!reason || x.reason === reason) &&
      (!lang || x.lang === lang) &&
      [x.name, x.awb, x.brand, x.city].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const group = {
    all: matches,
    active: matches.filter((x) => !closed(x) && x.state !== 'review'),
    review: matches
      .filter((x) => x.state === 'review')
      .sort((a, b) => priority(a) - priority(b) || a.updated - b.updated),
    done: matches.filter(closed),
  }
  const filtered = group[filter]
  $('filter').classList.toggle('filtered', !!(reason || lang || brand))
  set(
    'chips',
    Object.entries({ all: 'All', active: 'Active', review: 'Review', done: 'Closed' })
      .map(
        ([k, v]) =>
          `<button class="${filter === k ? 'chosen' : ''}" data-filter="${k}">${v} <small>${group[k].length}</small></button>`,
      )
      .join(''),
  )
  if (selectFirst && !filtered.some((x) => x.id === selected)) {
    selected = filtered[0]?.id || ''
    loadThread().catch(report)
  }
  const markup = filtered
    .map(
      (
        x,
      ) => `<button class="row ${selected === x.id ? 'selected' : ''}" data-id="${x.id}">${avatar(x.name)}
 <span class="rowBody"><span><strong>${h(x.name)}</strong><small>${rel(x.updated)}</small></span>
 <span class="reason ${x.incident ? 'flag' : ''}">${queueLabel(x) || label(x.reason, reasons)}</span>
 <span class="rowBottom">${badge(x.scan?.result === 'rto' && x.state === 'rescued' ? 'returned' : x.state)}<span>${h(x.brand)}</span></span></span></button>`,
    )
    .join('')
  const key = markup
  if (key !== latest) {
    set('list', markup || '<p class="empty">No matching shipments.</p>')
    latest = key
  }
}
function bubbles(c, phone = false) {
  let last = ''
  return c.messages
    .map((m) => {
      const mine = phone ? m.role === 'customer' : m.role !== 'customer'
      const day = date(m.at)
      const tag =
        last === day ? '' : `<div class="day">${day === date(Date.now()) ? 'Today' : day}</div>`
      last = day
      return (
        tag +
        `<div class="bubble ${mine ? 'mine' : 'other'}">${m.role === 'ops' ? '<b>Ops desk</b>' : ''}${h(m.text)}<span class="stamp">${time(m.at)} ${mine ? ic('CheckCheck') : ''}</span></div>`
      )
    })
    .join('')
}
function compose(placeholder) {
  return `<form class="compose" id="composer"><input maxlength="510" autocomplete="off" aria-label="${placeholder}" required name="text" placeholder="${placeholder}"><button aria-label="Send message" title="Send" class="send">${ic('Send')}</button></form>`
}
function timeline(c) {
  const list = c.history.map((e) => ({ ...e }))
  return list
    .reverse()
    .map(
      (e) =>
        `<li><span>${h(e.label)}</span><time title="${date(e.at)} IST">${time(e.at)}</time></li>`,
    )
    .join('')
}
function writeInfo(c) {
  if (c.trace?.length) {
    const count = c.receipt?.effects
    return `<div class="receipt"><b>${demo ? 'Simulated TMS' : 'TMS write history'}</b>
    <span>${c.trace.length} request${c.trace.length === 1 ? '' : 's'}${count != null ? ' · ' + count + ' stored change' + (count === 1 ? '' : 's') : ''}</span>
    ${c.trace.map((x) => `<div><code>${h(x.ref)}</code><span>${h(x.status)}</span></div>`).join('')}
    ${!demo ? '<button class="outline" data-do="verify">Check TMS record</button>' : ''}</div>`
  }
  if (c.dropReceipt && !closed(c))
    return '<p class="scenario">The simulator will save the change, then drop its first response. Confirm in Customer chat to see the retry.</p>'
  if (c.state === 'waiting' && c.reviewAt - c.created === 30000)
    return `<p class="scenario">${c.reminded ? 'Reminder sent.' : 'One reminder after 15 seconds.'} Desk review at 30 seconds without a reply.</p>`
  return ''
}
function details(c) {
  const line = (name, value) =>
    `<div class="field"><span>${name}</span><strong>${value}</strong></div>`
  return `<div class="detailSection"><h3>${ic('Package')} Shipment details <button class="smallOnly" data-do="hideDetails" aria-label="Close details">${ic('X')}</button></h3>
 <div class="awb">${h(c.awb)}<button title="Copy AWB" aria-label="Copy AWB" data-do="copy">${ic('Copy')}</button></div>
 ${line('Brand', h(c.brand))}${line('City', h(c.city))}${line('COD amount', price(c.amount))}${line('Attempt', h(c.attempt))}${line('Reason', label(c.reason, reasons))}
 ${c.incident ? `<div class="scenario alert"><b>Disputed update</b>${c.incident.referred ? 'Dispatch handoff recorded.' : 'Verify the original receipt with dispatch. A second update is blocked.'}</div>` : ''}
 ${c.outcome ? `<div class="outcome">${ic('CircleCheckBig')}${c.incident || c.scan ? 'Original · ' : ''}${label(c.outcome.action, actions)}</div>` : ''}
 ${c.outcome?.action === 'reattempt' ? line('Booked slot', h(c.outcome.payload.date) + ' · ' + h(c.outcome.payload.slot)) : ''}
 ${c.outcome?.action === 'prepaid' ? line('Payment', c.mode === 'PREPAID' ? 'Prepaid mode verified' : 'Pending') : ''}
 ${
   c.scan
     ? `<div class="scenario"><b>${c.scan.source === 'demo' ? 'Simulated final scan' : 'TMS final status'}</b>${c.scan.result === 'delivered' ? 'Delivered' : 'Returned to origin'} · ${date(c.scan.at)}</div>`
     : demo && c.outcome && !c.incident && !c.stopped
       ? '<button class="outline scan" data-do="scan">Simulate final scan</button>'
       : ''
 }
 ${c.voice ? '<div class="scenario"><b>Voice call · ' + h(c.voice.status.replaceAll('_', ' ')) + '</b>' + (c.voice.channel === 'browser' ? 'In-browser call · no phone number used' : 'Opt-in phone call') + '</div>' : ''}
 ${c.reminderProcessedAt ? '<p class="scenario">One reminder · ' + h(c.reminderSource || 'inbox') + ' · ' + h(date(c.reminderProcessedAt)) + '</p>' : ''}
 ${writeInfo(c)}</div><div class="detailSection timeline"><h3>${ic('History')} Timeline</h3><ol>${timeline(c)}</ol></div>`
}
function renderThread(c) {
  const human = c.state === 'human',
    isClosed = closed(c)
  const key = [
    c.id,
    c.state,
    c.lang,
    c.unverified,
    c.proposal,
    c.scan?.result,
    !!c.incident,
    c.voice?.status,
  ].join(':')
  if (lastThread !== key) {
    set(
      'chat',
      `<div class="chatHead"><button data-do="back" class="mobileOnly" aria-label="Back to inbox">${ic('ArrowLeft')}</button>${avatar(c.name)}<div class="who"><strong>${h(c.name)}</strong><div>${ic('Languages')} ${label(c.lang, languages)} <span>·</span> ${h(c.city)}</div></div>
   ${human && c.incident ? '<button class="outline take" data-do="refer">Log handoff</button>' : !isClosed && !c.unverified ? `<button class="outline take" data-do="${human ? 'resume' : 'takeover'}">${ic(human ? 'Bot' : 'Hand')}${human ? 'Resume agent' : 'Take over'}</button>` : badge(c.scan?.result === 'rto' && c.state === 'rescued' ? 'returned' : c.state)}
   <button class="smallOnly" data-do="details" aria-label="Shipment details">${ic('PanelRight')}</button>
   </div><div class="thread" id="thread"></div>
   ${c.incident && !isClosed ? '<div class="proposeBar alert">Disputed update · Check with dispatch before changing the booking.</div>' : human ? `<div class="proposeBar"><span>${c.proposal ? 'Awaiting customer confirmation' : 'Automation paused'}</span><button class="outline" data-do="propose">${c.proposal ? 'Change proposal' : 'Propose fix'}</button></div>` : ''}
   <div class="chatFoot">${human ? compose('Reply as operator') : `<span>${ic(isClosed ? 'LockKeyhole' : c.state === 'review' ? 'Headset' : 'Bot')}${isClosed ? 'Chat closed' : c.state === 'review' ? 'Needs review' : 'Agent active'}</span>`}
   <a href="#chat/${c.id}" target="_blank" rel="noopener" title="Open customer chat">${human ? 'Customer view' : 'Customer chat'} ${ic('ExternalLink')}</a></div>
   ${c.voice?.channel === 'browser' && ['planned', 'ringing', 'connected'].includes(c.voice.status) ? '<div class="voiceHint"><b>Voice demo</b> ' + (c.voice.status === 'planned' ? 'Open Customer chat. Stay silent for the 8s reminder and 16s call.' : c.voice.status === 'ringing' ? 'Ringing in Customer chat. Answer there.' : 'Connected in Customer chat.') + '</div>' : ''}`,
    )
    lastThread = key
  }
  updateBubbles(c)
  set('details', details(c))
}
function updateBubbles(c, phone = false) {
  const s = bubbles(c, phone)
  if ($('thread').dataset.key !== s) {
    const el = $('thread'),
      nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 110
    el.innerHTML = s
    el.dataset.key = s
    if (nearEnd) el.scrollTop = el.scrollHeight
  }
}
async function loadThread() {
  const id = selected
  if (!id) {
    lastThread = ''
    current = null
    set('chat', '<div class="empty">Select a shipment to view the conversation.</div>')
    set('details', '')
    return
  }
  const c = await api('ops/' + id)
  if (selected !== id) return
  current = c
  renderThread(c)
}
function insights() {
  const s = stats(rows)
  const eligible = rows.filter((x) => x.firstContactMs != null)
  const fast = eligible.filter((x) => x.firstContactMs <= 1800000).length
  const count = (fn) => rows.filter(fn).length
  const row = (name, value) =>
    `<div class="field"><span>${name}</span><strong>${value}</strong></div>`
  const funnel = [
    ['Contacted', s.contacts],
    ['Replied', count((x) => x.replied && x.contacted)],
    ['Confirmed a change', count((x) => x.confirmed && x.contacted)],
    ['TMS accepted', count((x) => x.accepted || x.resolved)],
    ['Provisional rescues', s.count],
  ]
    .map(
      ([name, n]) =>
        `<div class="barRow"><div>${name}</div><progress max="${s.contacts || 1}" value="${n}"></progress><b>${n}</b></div>`,
    )
    .join('')
  const cost = rows.reduce((n, x) => n + 0.35 * x.outbound + 8 * Number(x.review), 0)
  const delivered = count((x) => x.scan?.result === 'delivered')
  const returned = count((x) => x.scan?.result === 'rto')
  const next = rows.filter((x) => x.scan?.nextAttempt)
  const ratio = (a, b) => (b ? Math.round((a * 100) / b) + '% · ' + a + '/' + b : 'No scans yet')
  const table = (heading, dict, key) =>
    `<section><h2>${heading}</h2>${Object.entries(dict)
      .map(([v, name]) => {
        const items = rows.filter((x) => x[key] === v)
        if (!items.length) return ''
        const data = stats(items)
        return `<div class="barRow"><div>${h(name)}<span>${data.count} of ${data.contacts} rescued</span></div><progress value="${data.rate}" max="100"></progress><b>${data.rate}%</b></div>`
      })
      .join('')}</section>`
  return (
    `<section><h2>From outreach to resolution</h2>${funnel}</section>
    <section><h2>Service quality</h2>
    ${row('Contacted within 30 min', eligible.length ? fast + ' / ' + eligible.length : 'No timestamps')}
    ${row(
      'Awaiting desk review',
      count((x) => x.state === 'review'),
    )}
    ${row(
      'Writes awaiting receipt',
      count((x) => x.pending),
    )}
    ${row(
      'Shipments with retries',
      count((x) => x.retried),
    )}
    ${row(
      'Opted out',
      count((x) => x.state === 'opted_out'),
    )}
    <p class="note">Contact time starts at the failed attempt. Only chats with a valid attempt time are included. ${demo ? 'This desk uses simulated shipments.' : ''}</p></section>` +
    `<section><h2>Final delivery outcomes</h2>
    ${row('Delivered', delivered)}
    ${row('RTO among final scans', ratio(returned, delivered + returned))}
    ${row('Next attempt delivered', ratio(next.filter((x) => x.scan.result === 'delivered').length, next.length))}
    ${row(
      'Awaiting a final scan',
      count((x) => (x.accepted || x.resolved) && !x.scan),
    )}
    <p class="note">${demo ? 'Synthetic scans only. Select a booked shipment and use Simulate final scan.' : 'Check TMS record imports matching terminal statuses. Next attempt requires a matching attempt number.'} These are observed outcomes for checked cases. They do not measure incremental lift.</p></section>
    <section><h2>Dispatch follow-up</h2>
    ${row(
      'Disputed updates',
      count((x) => x.incident),
    )}
    ${row(
      'Open disputes',
      count((x) => x.incident && ['human', 'review'].includes(x.state)),
    )}
    ${row(
      'Referred to dispatch',
      count((x) => x.state === 'referred'),
    )}
    ${row(
      'Late replies in review',
      count((x) => x.lateReply && x.state === 'review'),
    )}
    <button class="outline scan" data-do="reviewQueue">Open review queue</button></section>` +
    table('Rescue by failure reason', reasons, 'reason') +
    table('Rescue by language', languages, 'lang') +
    `<section><h2>Estimated cost per rescue</h2><strong class="large">${s.count ? price((cost / s.count).toFixed(2)) : '—'}</strong><p>${price(cost.toFixed(2))} estimated spend across ${s.count} rescues. Assumes ₹0.35 per outbound message and ₹8 per desk review. Excludes hosting and any delivery charges.</p></section>
 <section><h2>How to read these numbers</h2><p>Resolved includes accepted returns. Rescue rate counts re-attempts, address updates and payment links over contacted shipments. A link does not prove payment. Disputes leave both totals. A final return removes rescue credit. Times use IST.</p>
 ${row(
   'Payment links pending',
   count((x) => x.paymentPending && !x.scan && !x.incident),
 )}</section>`
  )
}
async function refresh() {
  if (customer) return phone()
  const ticket = ++version
  const focus = tab === 'inbox' && selected
  // Refresh the queue and selected thread together. A later selection wins.
  const pending = focus ? api('ops/' + focus).catch(() => null) : null
  const data = await api('ops')
  if (ticket !== version) return
  rows = data.rows
  demo = data.demo
  visitor = data.visitor
  canConnect = data.canConnect
  if (!$('desk')) shell()
  set('online', '<i></i> Live')
  document
    .querySelectorAll('nav button')
    .forEach((el) => el.classList.toggle('activeTab', el.dataset.do === tab))
  set(
    'new',
    demo
      ? ic('Plus') + 'New chat'
      : visitor
        ? ic('Plus') + 'Open AWB'
        : ic('RefreshCw') + 'Poll feed',
  )
  set(
    'mode',
    ic('FlaskConical') +
      (demo ? 'Demo data' : 'TMS sandbox') +
      (canConnect ? ic('ChevronDown') : ''),
  )
  $('mode').disabled = !canConnect
  $('mode').title = canConnect ? 'Switch between demo and TMS sandbox' : 'Dedicated TMS desk'
  set('metrics', metrics())
  set('title', tab === 'inbox' ? 'Rescue inbox' : 'Rescue insights')
  $('desk').hidden = tab !== 'inbox'
  $('insights').hidden = tab === 'inbox'
  if (tab === 'insights') {
    set('insights', insights())
    return
  }
  if (!selected && !query && !brand && !reason && !lang && filter === 'all') selected = rows[0]?.id
  renderList()
  const detail = await pending
  if (ticket !== version) return
  if (
    detail &&
    selected === focus &&
    rows.some((x) => x.id === focus && x.state === detail.state)
  ) {
    current = detail
    renderThread(detail)
  } else await loadThread()
}
let shownOffer = null,
  typingOffer
let calendarDay, lastQuestion, lastChat
const chatCopy = {
  en: [
    'Type a message',
    'Chat closed · STOP to opt out',
    'You opted out of messages.',
    'Delivery support',
    'The proposal changed. Check the latest message and confirm again.',
  ],
  hi: [
    'संदेश लिखें',
    'चैट बंद है · संदेश रोकने के लिए STOP',
    'आपने संदेश बंद कर दिए हैं।',
    'डिलीवरी सहायता',
    'प्रस्ताव बदल गया है। नया संदेश पढ़कर फिर से पुष्टि करें।',
  ],
  hinglish: [
    'Message likhein',
    'Chat band hai · opt-out ke liye STOP',
    'Ab aapko message nahi aayenge.',
    'Delivery support',
    'Details badal gayi hain. Naya message padhkar phir confirm karein.',
  ],
  ta: [
    'செய்தியை உள்ளிடவும்',
    'முடிந்தது · நிறுத்த STOP',
    'செய்திகளை நிறுத்திவிட்டீர்கள்.',
    'டெலிவரி உதவி',
    'விவரங்கள் மாறியுள்ளன. புதிய செய்தியைப் படித்து மீண்டும் உறுதிப்படுத்தவும்.',
  ],
}
function renderOptions(c) {
  const slots = c.choices.filter((b) => b.day)
  const other = c.choices.filter((b) => !b.day)
  const option = (text, label) =>
    `<button data-offer="${h(c.offerVersion)}" data-choice="${h(text)}">${h(label)}</button>`
  let menu = other.map((b) => option(b.text, b.label)).join('')
  if (c.canDispute) {
    const issue = {
      en: 'Report a problem',
      hi: 'समस्या बताएँ',
      hinglish: 'Galat update report karein',
      ta: 'பிரச்சினையைத் தெரிவிக்கவும்',
    }[c.lang]
    menu += option(issue, issue)
  }
  if (slots.length) {
    const key = c.messages.length + '-' + slots[0].day
    if (lastQuestion !== key || !c.dates.includes(calendarDay)) calendarDay = slots[0].day
    lastQuestion = key
    const fmt = new Intl.DateTimeFormat({ hi: 'hi-IN', ta: 'ta-IN' }[c.lang] || 'en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    })
    menu += `<div class="days">${c.dates.map((day) => `<button aria-pressed="${day === calendarDay}" data-day="${h(day)}">${h(fmt.format(new Date(day + 'T00:00Z')))}</button>`).join('')}</div>`
    menu += slots.map((b) => option(calendarDay + ' ' + b.slot, b.slot)).join('')
  }
  set('choices', menu)
}
document.addEventListener('input', (e) => {
  if (!customer || e.target.form?.id !== 'composer') return
  if (!e.target.value.trim()) typingOffer = undefined
  else if (typingOffer === undefined) typingOffer = shownOffer
})
// The customer link receives the call independently of the operator's tab.
// Speech begins only on answer. No microphone, recording or personal data.
function playMenu(v) {
  const audio = window.speechSynthesis
  const notice = (s) => {
    if ($('voiceNote')) $('voiceNote').textContent = s
  }
  if (!audio) return notice('Audio unavailable · use the keypad below')
  audio.cancel()
  const voices = audio.getVoices()
  const match =
    voices.find((x) => x.lang === v.locale) ||
    voices.find((x) => x.lang.startsWith(v.locale.split('-')[0]))
  const english = !match && voices.length > 0 && v.locale !== 'en-IN'
  const speech = new SpeechSynthesisUtterance(
    (english ? v.fallback : v.script).replace(/^Dellivery/, 'Delivery'),
  )
  speech.lang = english ? 'en-US' : v.locale
  if (match) speech.voice = match
  speech.rate = 0.94
  speech.onerror = (e) => {
    if (!['interrupted', 'canceled'].includes(e.error))
      notice('Audio unavailable · use the keypad below')
  }
  notice(english ? 'English audio · local voice unavailable' : '')
  audio.speak(speech)
}
function renderVoice(v) {
  const box = $('voiceCall')
  if (!v) {
    if (box.open) {
      box.close()
      window.speechSynthesis?.cancel()
    }
    box.dataset.phase = ''
    return
  }
  if (box.dataset.phase === v.status && box.open) return
  box.dataset.phase = v.status
  const live = v.status === 'connected'
  const key = (k, label) =>
    '<button data-call="' + k + '"><b>' + k + '</b>' + h(label) + '</button>'
  set(
    'voiceCall',
    '<div class="voiceBody"><img width="58" height="58" alt="" src="/logo.svg">' +
      '<h2 id="voiceTitle">Dellivery ' +
      ic('BadgeCheck') +
      '</h2>' +
      (live
        ? '<p>' +
          h(v.script) +
          '</p><small id="voiceNote" role="status"></small>' +
          '<div class="keypad">' +
          key('1', v.chat) +
          key('2', v.team) +
          key('9', v.stop) +
          '</div>'
        : '<p role="alert">' +
          h(v.incoming) +
          '</p><div class="voiceWaves" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>') +
      '<div class="callActions"><button class="endCall" data-call="hangup">' +
      h(live ? v.end : v.decline) +
      '</button><button class="takeCall" data-call="' +
      (live ? 'replay' : 'answer') +
      '">' +
      h(live ? v.replay : v.answer) +
      '</button></div></div>',
  )
  if (!box.open) box.showModal()
}
async function voiceAction(k) {
  if (busy || !lastChat?.voice) return
  if (k === 'replay') return playMenu(lastChat.voice)
  busy = true
  version++
  window.speechSynthesis?.cancel()
  try {
    const view = await api('chat/' + customer + '/voice', { key: k })
    await phone(view)
    if (k === 'answer' && view.voice) playMenu(view.voice)
  } catch (err) {
    await phone().catch(report)
    if (err.message !== 'call_ended') report(err)
  } finally {
    busy = false
  }
}
$('voiceCall').addEventListener('cancel', (e) => {
  e.preventDefault()
  voiceAction('hangup')
})
$('voiceCall').addEventListener('click', (e) => {
  const key = e.target.closest('[data-call]')?.dataset.call
  if (key) voiceAction(key)
})
window.addEventListener('pagehide', () => {
  if (customer && $('voiceCall').open) window.speechSynthesis?.cancel()
})
async function phone(view) {
  const ticket = ++version
  const c = view || (await api('chat/' + customer))
  if (ticket !== version) return
  shownOffer = c.offerVersion
  lastChat = c
  renderVoice(c.voice)
  const copy = chatCopy[c.lang] || chatCopy.en
  if (!$('thread')) {
    set(
      'root',
      `<div class="phone"><section><div class="phoneTop"><img width="40" src="/logo.svg" alt=""><div><strong>Dellivery</strong><small id="chatBrand"></small></div>${ic('BadgeCheck')}</div><div class="thread" id="thread" aria-live="polite"></div><div id="choices"></div><div id="phoneFoot"></div></section></div>`,
    )
  }
  set('chatBrand', h(c.brand) + ' · ' + copy[3])
  document.documentElement.lang = { hi: 'hi', ta: 'ta', hinglish: 'hi-Latn' }[c.lang] || 'en'
  renderOptions(c)
  updateBubbles(c, true)
  const mode = c.stopped ? 'stopped' : closed(c) ? 'closed' : 'open'
  if ($('phoneFoot').dataset.mode !== mode + '-' + c.lang) {
    set(
      'phoneFoot',
      c.stopped
        ? '<div class="empty">' + copy[2] + '</div>'
        : compose(mode === 'closed' ? copy[1] : copy[0]),
    )
    $('phoneFoot').dataset.mode = mode + '-' + c.lang
  }
}
function modal(title, form, content, submit) {
  set(
    'dialog',
    `<form id="${form}"><h2>${title}<button type="button" data-do="close" aria-label="Close">${ic('X')}</button></h2>${content}<button class="primary">${submit}</button></form>`,
  )
  if (!$('dialog').open) $('dialog').showModal()
}
function select(name, title, dict, value, all = true) {
  return `<label>${title}<select name="${name}">${all ? '<option value="">All</option>' : ''}${Object.entries(
    dict,
  )
    .map(([k, v]) => `<option value="${h(k)}" ${k === value ? 'selected' : ''}>${h(v)}</option>`)
    .join('')}</select>${ic('ChevronDown')}</label>`
}
function proposeFix(c) {
  const kinds = {
    reattempt: 'Schedule a re-attempt',
    address_update: 'Correct address',
    prepaid: 'Switch to prepaid',
    rto: 'Confirm a return',
  }
  const choose = select(
    'action',
    'Proposed change',
    Object.fromEntries(c.allowed.map((a) => [a, kinds[a]])),
    c.proposal || c.allowed[0],
    false,
  )
  modal(
    'Propose a fix',
    'proposal',
    choose +
      '<div id="fields"></div><p>The customer must confirm this change in chat before it reaches the TMS. A different reply withdraws it.</p>',
    'Send for confirmation',
  )
  const action = $('proposal').elements.namedItem('action')
  const show = () => {
    $('dialog').querySelector('.formError')?.remove()
    const days = Object.fromEntries(
      c.dates.map((d) => [
        d,
        new Date(d + 'T00:00Z').toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          timeZone: 'Asia/Kolkata',
        }),
      ]),
    )
    set(
      'fields',
      action.value === 'reattempt'
        ? select('date', 'Delivery date (IST)', days, c.dates.at(-2), false) +
            select(
              'slot',
              'Time window',
              { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' },
              'morning',
              false,
            )
        : action.value === 'address_update'
          ? `<label>House and street in ${h(c.city)}<input name="line1" maxlength="160" required></label><label>Landmark<input name="landmark" maxlength="90" required></label><label>Serviceable PIN<input name="pincode" inputmode="numeric" pattern="[1-9][0-9]{5}" required></label>`
          : '',
    )
  }
  action.addEventListener('change', show)
  show()
}
function report(e) {
  if (customer && e.message === 'offer_changed') {
    $('composer')?.reset()
    typingOffer = undefined
    toast((chatCopy[lastChat?.lang] || chatCopy.en)[4])
    phone().catch(report)
    return
  }
  if ($('dialog').open) {
    const notice = document.createElement('p')
    notice.className = 'formError'
    notice.textContent =
      {
        no_open_ndr: 'No open NDR for this AWB.',
        invalid_slot: 'Choose a valid time within the next three days, excluding Sundays.',
        invalid_pin: 'That PIN is outside the service area. Check with the customer.',
        invalid_address: 'Include the house number, street, landmark and six-digit PIN.',
        unsafe_reply: 'Remove payment promises, contact details or links.',
        invalid_scan:
          'A final scan is already recorded or the shipment is ineligible. Refresh the desk.',
        scan_conflict: 'A different final status is on file. Check the original TMS record.',
        disabled_action: 'That action is unavailable for this shipment.',
        take_over_first: 'This case is no longer with you. Reopen it in the inbox.',
        tms_401: 'Check the sandbox key.',
        tms_403: 'Check the sandbox key.',
        tms_unavailable: 'TMS is temporarily unavailable. Please retry shortly.',
      }[e.message] || 'Could not open this shipment. Check the key and AWB.'
    $('dialog').querySelector('.formError')?.remove()
    $('dialog').querySelector('.primary').before(notice)
    return
  }
  if (e.message === 'operator_required') {
    modal(
      'Operator access',
      'login',
      '<label>Access token<input type="password" name="token" required></label>',
      'Sign in',
    )
    return
  }
  if ($('online')) set('online', 'Offline')
  const msg =
    {
      unsafe_reply: 'Promises, contact details and external links are blocked.',
      conversation_closed: 'This shipment is locked. Refreshing…',
      unknown_conversation: 'Conversation unavailable.',
      scan_conflict: 'Final statuses conflict. Please check the original TMS record.',
      busy_retry: 'Update in progress. Try again shortly.',
    }[e.message] || 'Couldn’t update the desk. Please retry.'
  if (!current && !$('thread'))
    set(
      'root',
      '<div class="empty">' +
        msg +
        ' <button class="outline" data-do="refresh">Retry</button></div>',
    )
  toast(msg)
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button')
  if (!b || busy) return
  const cmd = b.dataset.do
  try {
    if (customer && b.dataset.day) {
      calendarDay = b.dataset.day
      renderOptions(lastChat)
      return
    }
    if (customer && b.dataset.choice) {
      busy = true
      version++
      b.setAttribute('aria-busy', 'true')
      const result = await api('chat/' + customer, {
        text: b.dataset.choice,
        includeView: true,
        offerVersion: b.dataset.offer || null,
      })
      $('composer')?.reset()
      typingOffer = undefined
      await phone(result.view)
      return
    }
    if (b.dataset.id) {
      selected = b.dataset.id
      renderList()
      $('desk').classList.add('read')
      await loadThread()
      return
    }
    if (b.dataset.filter) {
      filter = b.dataset.filter
      renderList(true)
      return
    }
    switch (cmd) {
      case 'reviewQueue':
        tab = 'inbox'
        filter = 'review'
        query = reason = brand = lang = ''
        $('search').value = ''
        $('desk').classList.remove('read', 'showDetails')
        renderList(true)
        await refresh()
        break
      case 'scan':
        modal(
          'Simulate final scan',
          'scanResult',
          select(
            'result',
            'Courier outcome',
            current.outcome.action === 'rto'
              ? { rto: 'Returned to origin' }
              : { delivered: 'Delivered', rto: 'Returned to origin' },
            '',
            false,
          ) +
            '<p>This adds one final outcome to your demo inbox and Insights. It cannot change a real shipment.</p>',
          'Record simulated scan',
        )
        break
      case 'refer':
        modal(
          'Log dispatch handoff',
          'referCase',
          '<p>Record this only after you have passed the original receipt and correction to dispatch. This closes the desk conversation without changing the TMS or sending a message. It stays excluded from rescues.</p>',
          'Record handoff',
        )
        break
      case 'propose':
        proposeFix(current)
        break
      case 'import': {
        busy = true
        b.disabled = true
        b.textContent = 'Checking the feed…'
        try {
          const result = await api('ops/poll', {})
          $('dialog').close()
          tab = 'inbox'
          selected = query = brand = lang = reason = ''
          filter = 'all'
          $('search').value = ''
          await refresh()
          toast(
            result.events +
              ' open events checked. ' +
              (result.more ? 'More available.' : 'End of feed.'),
          )
        } finally {
          b.disabled = false
          b.textContent = 'Import up to 10 open NDRs'
        }
        break
      }
      case 'verify': {
        busy = true
        const rec = await api('ops/' + selected, { command: 'verify' })
        modal(
          'TMS record',
          'receipt',
          `<p>Shipment status · <b>${h(rec.status)}</b></p>${rec.paymentMode ? '<p>Payment mode · ' + h(rec.paymentMode) + '</p>' : ''}<p>Timeline events · ${rec.timelineSize ?? 'Unavailable'}</p><p>Events matching this action · ${rec.matchingEvents ?? 'Unavailable'}</p><p>Counts include earlier events for this AWB. Check the write history for individual attempts.</p>`,
          'Close',
        )
        break
      }
      case 'back':
        $('desk').classList.remove('read')
        break
      case 'details':
        $('desk').classList.add('showDetails')
        break
      case 'hideDetails':
        $('desk').classList.remove('showDetails')
        break
      case 'inbox':
      case 'insights':
        tab = cmd
        await refresh()
        break
      case 'close':
        $('dialog').close()
        break
      case 'copy':
        await navigator.clipboard.writeText(current.awb)
        toast('AWB copied')
        break
      case 'refresh':
        await refresh()
        toast('Up to date')
        break
      case 'connect':
        if (visitor) {
          sandboxKey = ''
          selected = ''
          filter = 'all'
          reason = brand = lang = query = ''
          $('search').value = ''
          await refresh()
          toast('Disconnected from sandbox')
          return
        }
        modal(
          'Connect TMS sandbox',
          'connect',
          '<p>View conversations for your own test tenant or open a shipment. Your key stays in this tab until reload. The server encrypts it for follow-up writes.</p><label>Sandbox API key<input type="password" name="key" autocomplete="off" required maxlength="512"></label><label>AWB (optional)<input name="awb" autocomplete="off" maxlength="100"></label>',
          'Connect',
        )
        break
      case 'new':
        if (visitor) {
          modal(
            'Open a shipment',
            'openAWB',
            '<p>Read the next batch from this tenant’s feed. Each new NDR starts one web chat.</p><button class="outline import" type="button" data-do="import">Import up to 10 open NDRs</button><label>Or enter one AWB<input name="awb" required autocomplete="off" maxlength="100"></label><p>Confirmed changes write to the sandbox.</p>',
            'Open conversation',
          )
          break
        }
        if (!demo) {
          const result = await api('ops/poll', {})
          toast(result.events + ' events checked')
          await refresh()
          return
        }
        modal(
          'New demo chat',
          'newDemo',
          select(
            'reason',
            'Failed delivery reason',
            Object.fromEntries(Object.values(reasons).map((x, i) => [i, x])),
            '0',
            false,
          ) +
            select('lang', 'Customer language', languages, 'en', false) +
            select(
              'brand',
              'Brand policy',
              {
                boAt: 'boAt · Friendly',
                Wakefit: 'Wakefit · Formal',
                'COD Demo': 'COD Demo · English & Hindi, no prepaid',
              },
              'boAt',
              false,
            ) +
            select(
              'scenario',
              'Scenario',
              {
                normal: 'Standard delivery',
                lost: 'Lose the first write response',
                quiet: 'No reply · 15 second reminder',
                voice: 'Voice call · 8s reminder, 16s call',
              },
              'normal',
              false,
            ) +
            '<p>Open Customer chat to reply as the recipient. Demo changes stay in the simulator.</p>',
          'Start conversation',
        )
        {
          const controls = $('newDemo').elements
          controls.namedItem('scenario').onchange = (event) => {
            $('newDemo').querySelector('p').textContent =
              event.target.value === 'voice'
                ? 'Simulate prior voice consent. Open Customer chat and wait 16 seconds. A browser call will ring there. No phone number is used.'
                : 'Open Customer chat to reply as the recipient. Demo changes stay in the simulator.'
          }
          controls.namedItem('brand').onchange = () => {
            const restrict = controls.namedItem('brand').value === 'COD Demo'
            const language = controls.namedItem('lang')
            for (const option of language.options)
              option.disabled = restrict && !['en', 'hi'].includes(option.value)
            if (language.selectedOptions[0]?.disabled) language.value = 'en'
          }
        }
        break
      case 'filters':
        modal(
          'Filter shipments',
          'apply',
          select(
            'brand',
            'Brand',
            Object.fromEntries([...new Set(rows.map((x) => x.brand))].sort().map((b) => [b, b])),
            brand,
          ) +
            select('reason', 'Failure reason', reasons, reason) +
            select('lang', 'Language', languages, lang) +
            '<button type="button" data-do="reset">Clear filters</button>',
          'Apply filters',
        )
        break
      case 'reset':
        brand = reason = lang = query = ''
        $('search').value = ''
        filter = 'all'
        $('dialog').close()
        renderList(true)
        break
      case 'takeover':
      case 'resume':
        busy = true
        await api('ops/' + selected, { command: cmd })
        await refresh()
        toast(cmd === 'takeover' ? 'Agent paused. You can reply now.' : 'Agent resumed.')
        break
    }
  } catch (err) {
    report(err)
  } finally {
    b.removeAttribute('aria-busy')
    busy = false
  }
})
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (busy) return
  const form = e.target,
    d = Object.fromEntries(new FormData(form))
  busy = true
  const btn = form.querySelector('.primary,.send')
  if (btn) {
    btn.disabled = true
    btn.setAttribute('aria-busy', 'true')
  }
  version++
  try {
    if (form.id === 'composer') {
      if (!d.text.trim()) return
      const result = await api(customer ? 'chat/' + customer : 'ops/' + selected, {
        text: d.text,
        command: 'reply',
        ...(customer
          ? {
              includeView: true,
              offerVersion: typingOffer === undefined ? shownOffer : typingOffer,
            }
          : {}),
      })
      typingOffer = undefined
      form.reset()
      if (customer) {
        await phone(result.view)
        $('composer')?.querySelector('input')?.focus()
        return
      }
    }
    if (form.id === 'login') {
      sessionStorage.opsToken = token = d.token
    }
    if (['connect', 'openAWB'].includes(form.id)) {
      const key = d.key?.trim() || sandboxKey
      const result = d.awb?.trim()
        ? await api('eval/conversations', { awb: d.awb.trim(), tms_api_key: key })
        : null
      sandboxKey = key
      selected = result?.conversation_id || ''
      filter = 'all'
      reason = brand = lang = query = ''
      $('search').value = ''
      if (selected) $('desk').classList.add('read')
      form.reset()
    }
    if (form.id === 'apply') {
      brand = d.brand
      reason = d.reason
      lang = d.lang
      renderList(true)
    }
    if (form.id === 'proposal') {
      await api('ops/' + selected, { ...d, command: 'propose' })
      toast('Proposal sent for customer confirmation.')
    }
    if (form.id === 'scanResult' || form.id === 'referCase') {
      const scan = form.id === 'scanResult'
      await api('ops/' + selected, { command: scan ? 'simulate_scan' : 'refer', ...d })
      toast(
        scan
          ? 'Simulated scan recorded in Insights.'
          : 'Handoff recorded. Original update retained.',
      )
    }
    if (form.id === 'newDemo') {
      const result = await api('ops/demo', d)
      selected = result.id
      tab = 'inbox'
      filter = 'all'
      reason = brand = lang = query = ''
      $('search').value = ''
      $('desk').classList.add('read')
      $('list').scrollTop = 0
    }
    $('dialog').close()
    await refresh()
    if (form.id === 'composer') form.querySelector('input')?.focus()
  } catch (err) {
    report(err)
  } finally {
    busy = false
    if (btn) {
      btn.disabled = false
      btn.removeAttribute('aria-busy')
    }
  }
})
await refresh().catch(report)
setInterval(() => {
  if (!busy && !document.hidden && !$('dialog').open) refresh().catch(report)
}, 4500)
window.addEventListener('focus', () => {
  if (!busy) refresh().catch(report)
})
window.addEventListener('hashchange', () => location.reload())
