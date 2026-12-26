import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { Store } from './store.mjs'

export function localStore(file, secret, delay) {
  const conn = new DatabaseSync(file)
  conn.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;')
  conn.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const db = new Store(async (sql, ...args) => conn.prepare(sql).all(...args), secret, delay)
  db.close = () => conn.close()
  return db
}
