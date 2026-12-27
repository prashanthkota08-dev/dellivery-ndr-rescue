import { Store } from './src/store.mjs'
import { createApp } from './src/app.mjs'

// Cloudflare D1 adapter. Serve public/ as static assets.
function desk(env, ctx) {
  const sql = async (q, ...values) =>
    (
      await env.DB.prepare(q)
        .bind(...values)
        .all()
    ).results
  return createApp(
    new Store(sql, env.STORAGE_SECRET, Number(env.REMINDER_MINUTES || 60) * 60000),
    env,
    fetch,
    ctx ? { waitUntil: (promise) => ctx.waitUntil(promise) } : {},
  )
}
export default {
  async fetch(request, env, ctx) {
    const app = desk(env, ctx)
    const res = await app.fetch(request)
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/') && !path.endsWith('/delivery') && path !== '/api/jobs/reminders')
      ctx.waitUntil(app.timers(5, 'web'))
    return res
  },
  async scheduled(event, env, ctx) {
    const app = desk(env)
    ctx.waitUntil(app.timers())
    if (env.TMS_API_KEY) ctx.waitUntil(app.poll(1))
  },
}
