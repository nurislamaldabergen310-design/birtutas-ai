import { seed } from './seed.js'
const cloud = Boolean(process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN)
const key = process.env.VERCEL_ENV === 'production' ? 'campus-v4.json' : 'preview-v4.json'
let db
async function read() {
  if (cloud) {
    const { get, head, BlobNotFoundError } = await import('@vercel/blob')
    // The write API expects the canonical storage ETag, not the CDN response header.
    let metadata
    try {
      metadata = await head(key)
    } catch (e) {
      if (e instanceof BlobNotFoundError) return {}
      throw e
    }
    if (!metadata.etag) throw Error('Missing storage version')
    const result = await get(metadata.url, { access: 'private', useCache: false })
    if (!result) throw Error('Missing blob content')
    if (!result.blob?.etag || !result.stream) throw Error('Missing version')
    return { raw: await new Response(result.stream).text(), etag: metadata.etag }
  }
  if (!db) {
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(process.env.DB_PATH || '.data/campus.db')
    db.exec('CREATE TABLE IF NOT EXISTS campus(id INTEGER PRIMARY KEY, data TEXT)')
  }
  return { raw: db.prepare('SELECT data FROM campus WHERE id=1').get()?.data }
}
async function commit(old, next, etag) {
  if (cloud) {
    const { put, BlobPreconditionFailedError } = await import('@vercel/blob')
    try {
      await put(key, next, {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: Boolean(etag),
        ifMatch: etag,
      })
      return true
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || /already exists/i.test(e.message)) {
        console.warn('Concurrent update', Boolean(etag), e.name)
        return false
      }
      throw e
    }
  }
  return (
    old
      ? db.prepare('UPDATE campus SET data=? WHERE id=1 AND data=?').run(next, old)
      : db.prepare('INSERT OR IGNORE INTO campus VALUES(1,?)').run(next)
  ).changes
}
// Retry against fresh data if another device committed first.
export async function transaction(fn, write = true) {
  for (let i = 0; i < 6; i++) {
    const { raw, etag } = await read()
    const state = raw
      ? JSON.parse(raw)
      : { ...seed(), users: {}, sessions: {}, limits: {}, drafts: {}, version: 1 }
    const result = fn(state)
    if (!write || (await commit(raw, JSON.stringify(state), etag))) return result
  }
  throw Error('Busy')
}
