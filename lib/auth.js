import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { transaction } from './store.js'
const derive = promisify(scrypt)
const hash = (x) => createHash('sha256').update(x).digest('hex')
export const random = () => randomBytes(32).toString('hex')
export function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error('Invalid request'), { status })
}
export function guard(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method === 'GET') return
  check(req.method === 'POST' && req.headers['content-type']?.split(';')[0] === 'application/json', 415)
  const scheme = process.env.VERCEL || process.env.SECURE_COOKIE ? 'https' : 'http'
  check(!req.headers.origin || req.headers.origin === scheme + '://' + req.headers.host, 403)
  check(!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin', 403)
}
export function fail(res, e) {
  if (!e.status) console.error('Service failure', e.name, e.code || 'unknown')
  res.status(e.status || 503).json({ error: e.status ? 'Request rejected' : 'Service unavailable' })
}
export const sid = (req) => hash(req.headers.cookie?.match(/(?:^|;\s*)ba=([a-f0-9]{64})(?:;|$)/)?.[1] || '')
const accounts = {
  komendant: ['k', 'MODERATOR_PASSWORD'],
  maman: ['s', 'SPECIALIST_PASSWORD'],
  student: ['u', 'STUDENT_PASSWORD'],
}
export function current(d, req) {
  const s = d.sessions[sid(req)]
  check(s?.until > Date.now(), 401)
  const user = d.users[s.login]
  check(user && s.rev === user.rev, 401)
  const account = accounts[user.login]
  if (account) check(user.rev === hash((process.env[account[1]] || '') + user.login), 401)
  const expected = req.headers['x-campus-user']
  if (expected !== undefined) check(expected === user.login, 401)
  return user
}
export function limit(d, key, n, ms) {
  const now = Date.now()
  for (const table of [d.limits, d.sessions, d.drafts])
    for (const [k, v] of Object.entries(table)) if (v.until <= now) delete table[k]
  const bucket = (d.limits[key] ??= { until: now + ms, count: 0 })
  return ++bucket.count <= n
}
export async function authenticate(req, res, b) {
  const login = String(b.login || '')
    .trim()
    .toLowerCase()
  const pass = b.password
  check(
    /^[a-z][a-z0-9_.-]{2,31}$/.test(login) &&
      !Object.hasOwn(Object.prototype, login) &&
      typeof pass === 'string' &&
      pass.length <= 128,
  )
  const ip = process.env.VERCEL ? req.headers['x-real-ip'] || 'shared' : req.socket.remoteAddress
  check(
    await transaction((d) => limit(d, 'ip' + hash(ip), 40, 600000) && limit(d, 'login' + login, 12, 600000)),
    429,
  )
  const staff = accounts[login]
  let user = await transaction((d) => d.users[login], false)
  if (b.action === 'register') {
    check(!staff && !user && process.env.INVITE_CODE && b.invite === process.env.INVITE_CODE, 403)
    check(
      pass.length >= 10 &&
        typeof b.name === 'string' &&
        b.name.trim().length >= 2 &&
        b.name.length <= 64 &&
        ['A', 'B'].includes(b.dorm) &&
        typeof b.room === 'string' &&
        /^[1-5]0[1-8]$/.test(b.room),
    )
    const salt = random()
    user = {
      login,
      name: b.name.trim(),
      room: b.room,
      dorm: b.dorm,
      role: 'u',
      salt,
      digest: (await derive(pass, salt, 64)).toString('hex'),
      rev: random(),
    }
  } else if (staff) {
    const secret = process.env[staff[1]]
    check(secret?.length >= 12 && timingSafeEqual(Buffer.from(hash(pass)), Buffer.from(hash(secret))), 401)
    user = {
      login,
      name: login === 'student' ? 'Аружан С.' : login,
      room: '305',
      dorm: 'A',
      role: staff[0],
      rev: hash(secret + login),
    }
  } else {
    const candidate = await derive(pass, user?.salt || random(), 64)
    check(user && timingSafeEqual(candidate, Buffer.from(user.digest, 'hex')), 401)
  }
  const token = random()
  await transaction((d) => {
    if (b.action === 'register') check(!d.users[login], 409)
    user.seen = d.users[login]?.seen || 0
    d.users[login] = user
    delete d.drafts[sid(req)]
    delete d.limits['login' + login]
    delete d.sessions[sid(req)]
    d.sessions[hash(token)] = { login, rev: user.rev, until: Date.now() + 28800000 }
  })
  cookie(res, token)
}
export function cookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    'ba=' +
      token +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (token ? 28800 : 0) +
      (process.env.VERCEL || process.env.SECURE_COOKIE ? '; Secure' : ''),
  )
}
