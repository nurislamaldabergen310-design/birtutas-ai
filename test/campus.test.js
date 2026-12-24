import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
for (const key of ['BLOB_READ_WRITE_TOKEN', 'VERCEL', 'ANTHROPIC_API_KEY']) delete process.env[key]
const password = randomUUID()
Object.assign(process.env, {
  DB_PATH: ':memory:',
  STUDENT_PASSWORD: password,
  MODERATOR_PASSWORD: password,
  SPECIALIST_PASSWORD: password,
  INVITE_CODE: randomUUID(),
})
const { default: campus } = await import('../api/campus.js')
const { default: ai } = await import('../api/ai.js')
async function call(cookie = '', body, code = 200, handler = campus, origin = 'http://campus.test') {
  const req = {
    method: body ? 'POST' : 'GET',
    headers: { host: 'campus.test', cookie, origin, 'content-type': 'application/json' },
    body,
    socket: { remoteAddress: 'local' },
  }
  const res = {
    setHeader(k, v) {
      if (k === 'Set-Cookie') this.cookie = v.split(';')[0]
    },
    status(n) {
      this.code = n
      return this
    },
    json(x) {
      this.data = x
    },
  }
  await handler(req, res)
  assert.equal(res.code, code, body?.action)
  return res.cookie || res.data
}
const login = (user) => call('', { action: 'login', login: user, password })
const ticket = {
  cat: 'electric',
  desc: 'Розетка шығып кетті',
  floor: '2',
  dorm: 'B',
  room: '201',
  urg: 'high',
  contact: 'personal',
  owner: 'fake',
}
async function submit(cookie, data) {
  const { nonce } = await call(cookie, { action: 'prepare', ticket: data })
  return (await call(cookie, { action: 'confirm', nonce })).id
}
test('Authentication and origin checks cover both endpoints', async () => {
  await call('', undefined, 401)
  await call('', { messages: [] }, 401, ai)
  await call('', { action: 'login', login: 'student', password: 'incorrect' }, 401)
  await call('', { action: 'login', login: 'student', password }, 403, campus, 'https://outside.test')
  const student = await login('student')
  await call(student, { action: 'logout' })
  await call(student, undefined, 401)
})
test('Private draft, explicit confirmation, duplicate protection and moderator reply', async () => {
  const u = await login('student'),
    k = await login('komendant')
  const count = (await call(k)).reqs.length
  const { nonce } = await call(u, { action: 'prepare', ticket })
  assert.equal((await call(k)).reqs.length, count)
  await call(u, { action: 'confirm', nonce: 'wrong' }, 409)
  const [a, b] = await Promise.all([
    call(u, { action: 'confirm', nonce }),
    call(u, { action: 'confirm', nonce }),
  ])
  assert.equal(a.id, b.id)
  const list = (await call(k)).reqs
  assert.equal(list.length, count + 1)
  assert.match(list[0].author, /@student.*305/)
  assert.equal(list[0].room, '201')
  await call(u, { action: 'ticket', id: a.id, status: 'resolved' }, 403)
  await call(k, { action: 'ticket', id: a.id, status: 'progress' })
  await call(k, { action: 'ticket', id: a.id, reply: 'В работе' })
  const item = (await call(u)).reqs[0]
  assert.equal(item.status, 'progress')
  assert.equal(item.history.at(-1).reply, 'В работе')
})
test('Invitation, student isolation, anonymous profiles and confidential routing', async () => {
  const loginData = {
    action: 'register',
    login: 'resident2',
    name: 'Test Name',
    room: '407',
    dorm: 'B',
    password,
    role: 'k',
  }
  await call('', loginData, 403)
  const u = await call('', { ...loginData, invite: process.env.INVITE_CODE })
  const k = await login('komendant'),
    s = await login('maman'),
    other = await login('student')
  assert.equal((await call(u)).admin, null)
  const id = await submit(u, { ...ticket, anon: true, summary: 'Test Name' })
  const anon = (await call(k)).reqs.find((r) => r.id === id)
  assert.doesNotMatch(JSON.stringify(anon), /Test Name|407|resident2|personal|owner|author/)
  assert(!(await call(other)).mine.includes(id))
  assert(!(await call(other)).reqs.some((r) => r.id === id))
  const privateId = await submit(u, { ...ticket, desc: 'Мне угрожают в коридоре' })
  assert(!(await call(k)).reqs.some((r) => r.id === privateId))
  assert((await call(s)).reqs.some((r) => r.id === privateId && r.anon))
  await call(k, { action: 'ticket', id: privateId, status: 'resolved' }, 403)
  await call(s, { action: 'ticket', id, status: 'resolved' }, 403)
  await call(u, { action: 'notices', data: [] }, 403)
})
test('Claude API budget is enforced server-side with a simulated provider', async () => {
  const u = await login('student')
  const original = global.fetch
  process.env.ANTHROPIC_API_KEY = 'simulation'
  process.env.AI_DAILY_LIMIT = '1'
  global.fetch = async () => Response.json({ content: [{ type: 'text', text: 'OK' }] })
  try {
    const request = { tier: 'default', messages: [{ role: 'user', content: 'hello' }] }
    assert.equal((await call(u, request, 200, ai)).content[0].text, 'OK')
    await call(u, request, 429, ai)
  } finally {
    global.fetch = original
    delete process.env.ANTHROPIC_API_KEY
  }
})
test('Anonymous defaults remove location, identity, contact, AI summary and follow-up text', async () => {
  const u = await login('resident2'),
    k = await login('komendant')
  const id = await submit(u, {
    ...ticket,
    anon: true,
    desc: 'Test Name @resident2, room 407, +7 777 444 22 11 or student@example.org, розетка сломана',
    question: 'Test Name',
    summary: 'Test Name',
  })
  const r = (await call(k)).reqs.find((x) => x.id === id)
  assert.equal(r.room + r.floor + r.dorm + r.contact + r.summary + r.question, '')
  assert.doesNotMatch(r.desc, /407|Test Name|resident2|777|example/)
  assert.match(r.desc, /розетка/)
  await call(k, { action: 'ticket', id, reply: 'Принято' })
  assert.equal((await call(u)).reqs.find((x) => x.id === id).history.at(-1).reply, 'Принято')
  const otherId = await submit(u, { ...ticket, anon: true, shareLocation: true })
  const other = (await call(k)).reqs.find((x) => x.id === otherId)
  assert.equal(other.room, '201')
  assert.equal(other.author, undefined)
  assert.equal(other.contact, '')
})
test('Only the latest draft in the current session is valid', async () => {
  const a = await login('student'),
    b = await login('student')
  const old = await call(a, { action: 'prepare', ticket })
  const latest = await call(a, { action: 'prepare', ticket: { ...ticket, anon: true } })
  await call(a, { action: 'confirm', nonce: old.nonce }, 409)
  await call(b, { action: 'confirm', nonce: latest.nonce }, 409)
  await call(a, { action: 'logout' })
  await call(a, { action: 'confirm', nonce: latest.nonce }, 401)
})
test('Rotating a role password invalidates active sessions', async () => {
  const a = await login('maman')
  process.env.SPECIALIST_PASSWORD = randomUUID()
  try {
    await call(a, undefined, 401)
  } finally {
    process.env.SPECIALIST_PASSWORD = password
  }
})
test('Server controls allowed assistant tools and prevents staff-only tasks for students', async () => {
  const u = await login('student')
  process.env.ANTHROPIC_API_KEY = 'simulation'
  try {
    const messages = [{ role: 'user', content: 'hello' }]
    await call(u, { tier: 'default', system: 'custom', messages }, 400, ai)
    await call(u, { tier: 'default', tools: [], messages }, 400, ai)
    await call(
      u,
      {
        tier: 'quick',
        messages: [{ role: 'user', content: 'Translate this dormitory announcement into Russian.' }],
      },
      403,
      ai,
    )
  } finally {
    delete process.env.ANTHROPIC_API_KEY
  }
})
test('Shared settings reject invalid data and preserve the existing duty roster', async () => {
  const k = await login('komendant')
  const { version, duty } = await call(k)
  await call(k, { action: 'dutyPlan', version, data: {} }, 400)
  await call(k, { action: 'notices', version, data: [null] }, 400)
  await call(k, { action: 'dutyPlan', version, data: duty })
  await call(k, { action: 'dutyPlan', version, data: duty }, 409)
})
test('A complete intake requests only a structured draft and passes no private history', async () => {
  const { payload } = await import('../lib/assistant.js')
  const messages = [{ role: 'user', content: 'Розетка шығып кетті, 305 бөлме' }]
  const params = payload(
    { tier: 'default', purpose: 'draft', lang: 'kk', messages },
    { role: 'u', room: '407', login: 'privateuser' },
    [],
  )
  assert.deepEqual(params.tool_choice, { type: 'tool', name: 'create_request' })
  assert.equal(params.tools.length, 1)
  assert.doesNotMatch(JSON.stringify(params), /privateuser|407/)
})
