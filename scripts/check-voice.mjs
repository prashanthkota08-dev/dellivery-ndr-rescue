// This script creates isolated demo chats. It cannot supply a dial destination.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
const base = new URL(process.argv[2] || 'http://127.0.0.1:8787')
const desk = crypto.randomUUID()
async function api(path, data, expected = 200) {
  const res = await fetch(new URL('/api/' + path, base), {
    method: data ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-desk-id': desk },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  assert.equal(res.status, expected, path.split('/')[0] + ' HTTP ' + res.status)
  return res.json()
}
assert.equal((await api('ops')).demo, true, 'Run against the public demo')
const { id } = await api('ops/demo', { reason: 0, lang: 'hi', scenario: 'voice' })
console.log('Chat created. No page, polling or timer requests for 22 seconds.')
await sleep(22000)
const evidence = await api('ops/' + id + '/delivery')
console.log(
  'Persisted reminder count, source, lag (ms), call state:',
  evidence.reminders,
  evidence.source,
  evidence.processedAt - evidence.at,
  evidence.voice?.status,
)
assert.equal(evidence.reminders, 1)
assert.ok(
  ['background', 'sweep'].includes(evidence.source),
  'Reminder needs to run without a visitor',
)
assert.ok(evidence.processedAt >= evidence.at)
assert.equal(evidence.voice.status, 'ringing')
const path = 'chat/' + id + '/voice'
const answer = await api(path, { key: 'answer' })
assert.equal(answer.voice.locale, 'hi-IN')
assert.match(answer.voice.script, /टीम/)
assert.equal(answer.voice.status, 'connected')
const back = await api(path, { key: '1' })
assert.equal(back.state, 'active')
assert.ok(back.choices.length)
await api(path, { key: '1' }, 409)
const c = await api('ops/' + id)
assert.equal(c.voice.status, 'chat_requested')
assert.equal(c.outcome, null)
assert.equal(c.history.filter((x) => x.label === 'Voice · ringing').length, 1)
assert.equal((await api('ops/' + id + '/delivery')).reminders, 1)
console.log(
  'PASS background reminder, one browser call, Hindi menu, return to chat and duplicate rejection',
)
