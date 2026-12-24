import { transaction } from '../lib/store.js'
import { guard, fail, check, authenticate, current, limit, cookie, sid, random } from '../lib/auth.js'
import { CONF_RE, privateTicket } from '../public/privacy.js'
import { CATS, ST } from '../lib/seed.js'
const clean = (v, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const visible = (u, r) => (u.role === 'u' ? u.login === r.owner : u.role === (r.conf ? 's' : 'k'))
function snapshot(d, u) {
  const { login, name, room, dorm, role } = u
  const reqs = d.reqs
    .filter((r) => visible(u, r))
    .map(({ owner, ...r }) => {
      if (r.anon && owner) return privateTicket(r, d.users[owner])
      if (!r.anon && owner) {
        const a = d.users[owner]
        r.author = [a.name, '@' + owner, a.dorm + ' · ' + a.room].join('  /  ')
      }
      return r
    })
  const mine = role === 'u' ? reqs.map((r) => r.id) : []
  const notes = reqs.flatMap((r) =>
    r.history
      .filter((h) => h.notify)
      .map((h) => ({
        to: 'req:' + r.id,
        t: h.t,
        type: 'status',
        kk: r.id + ' · ' + (h.reply || 'Өтініш күйі өзгерді'),
        ru: r.id + ' · ' + (h.reply || 'Статус изменён'),
      })),
  )
  return {
    version: d.version,
    profile: { login, name, role },
    my: { room, dorm, floor: room[0] },
    admin: role === 'u' ? null : { user: login, role },
    reqs,
    mine,
    surveyCount: d.survey.length,
    notes: [...notes, ...d.notes.filter((n) => n.to === 'room:' + dorm + '-' + room)],
    ratings: Object.fromEntries(reqs.filter((r) => r.rating).map((r) => [r.id, r.rating])),
    seen: u.seen || 0,
    notices: d.notices,
    duty: d.duty,
    kbx: d.kbx,
    lf: d.lf.map(({ owner, ...item }) => ({ ...item, own: owner === login })),
    lfCounter: d.lf.length,
    survey: role === 'k' ? d.survey : [],
    sa: role === 'k' ? d.sa : null,
  }
}
function prepare(d, u, b, key) {
  check(u.role === 'u', 403)
  const x = b.ticket || {},
    desc = clean(x.desc, 2000)
  check(
    desc.length >= 8 &&
      desc === x.desc &&
      CATS.includes(x.cat) &&
      (x.anon === undefined || typeof x.anon === 'boolean'),
  )
  const conf = x.cat === 'confidential' || CONF_RE.test(desc)
  const cat = conf ? 'confidential' : x.cat
  const anon = conf || x.anon === true
  const urg = ['high', 'medium', 'low'].includes(x.urg) ? x.urg : 'medium'
  const shareLocation = !anon || x.shareLocation === true
  if (shareLocation)
    check(
      ['A', 'B'].includes(x.dorm) &&
        /^[1-5]$/.test(clean(x.floor)) &&
        clean(x.room, 48) &&
        x.room.length <= 48,
    )
  let ticket = {
    shareLocation,
    desc,
    cat,
    conf,
    anon,
    urg,
    dorm: x.dorm,
    floor: x.floor,
    room: clean(x.room, 48),
    contact: anon ? '' : clean(x.contact, 100),
    dept: cat,
    summary: anon ? '' : clean(x.summary),
    source: x.source === 'ai' ? 'ai' : 'rules',
    question: clean(x.question),
  }
  if (anon) ticket = privateTicket(ticket, u)
  if (conf) Object.assign(ticket, { risk: urg, riskSource: 'rules', signals: [] })
  const nonce = random()
  d.drafts[key] = { ticket, nonce, until: Date.now() + 900000 }
  return { ticket, nonce }
}
function mutate(d, u, b, key) {
  const now = Date.now()
  if (b.action === 'prepare') return prepare(d, u, b, key)
  if (b.action === 'confirm') {
    const draft = d.drafts[key]
    check(u.role === 'u' && draft && draft.nonce === b.nonce && draft.until > now, 409)
    if (draft.id) return { id: draft.id }
    check(limit(d, 'create:' + u.login, 12, 600000), 429)
    const id = 'BA-' + String(++d.counter).padStart(4, '0')
    d.reqs.unshift({
      ...draft.ticket,
      id,
      owner: u.login,
      status: 'new',
      staff: '',
      created: now,
      history: [{ s: 'new', t: now }],
    })
    draft.id = id
    delete draft.ticket
    d.version++
    return { id }
  }
  if (b.action === 'ticket') {
    const r = d.reqs.find((x) => x.id === b.id)
    check(r && visible(u, r), 403)
    if (u.role === 'u') {
      check(r.status === 'resolved' && [1, 2, 3, 4, 5].includes(b.rating), 403)
      r.rating = b.rating
    } else if (typeof b.staff === 'string') r.staff = clean(b.staff, 80)
    else {
      const reply = clean(b.reply, 1500)
      check(reply || ST.includes(b.status))
      if (reply) check(reply === b.reply.trim())
      const last = r.history.at(-1)
      if ((!reply && b.status === r.status) || (reply && last.reply === reply && now - last.t < 30000))
        return { version: d.version }
      if (!reply) r.status = b.status
      r.history.push({ s: r.status, t: now, notify: true, reply })
    }
  } else if (b.action === 'seen') u.seen = now
  else if (b.action === 'survey') {
    const a = b.item || {}
    check(
      u.role === 'u' &&
        Array.isArray(a.p) &&
        a.p.every((x) => typeof x === 'string') &&
        Number.isInteger(a.c) &&
        a.c >= 0 &&
        a.c <= 5,
    )
    d.survey.push({
      id: random(),
      t: now,
      p: a.p.slice(0, 12),
      c: a.c,
      cm: clean(a.cm, 600),
      ...Object.fromEntries(['w', 's', 'd', 'x', 'u'].map((k) => [k, clean(a[k], 40)])),
    })
  } else if (b.action === 'lost') {
    const a = b.item || {}
    check(['lost', 'found'].includes(a.type) && clean(a.title) && clean(a.desc))
    d.lf.unshift({
      id: 'LF-' + String(d.lf.length + 1).padStart(3, '0'),
      owner: u.login,
      t: now,
      type: a.type,
      title: clean(a.title),
      desc: clean(a.desc, 800),
      place: clean(a.place),
      contact: clean(a.contact),
      status: 'open',
      matches: [],
      tags: (Array.isArray(a.tags) ? a.tags : []).slice(0, 12).map((x) => clean(x, 36)),
    })
  } else if (b.action === 'returned') {
    const a = d.lf.find((x) => x.id === b.id)
    check(a && (a.owner === u.login || u.role === 'k'), 403)
    a.status = 'returned'
  } else if (b.action === 'remind') {
    check(u.role === 'k' && d.duty[b.key] && /^[1-5]0[1-8]$/.test(b.room), 403)
    d.notes.unshift({
      to: 'room:' + b.key[0] + '-' + b.room,
      t: now,
      type: 'duty',
      kk: clean(b.kk),
      ru: clean(b.ru),
    })
  } else if (b.action === 'duty') {
    const item = d.duty[b.key]?.weeks.find((w) => w.start === b.start)?.items.find((i) => i.task === b.task)
    check(
      item &&
        b.start <= now &&
        (u.role === 'k' || (u.role === 'u' && item.room === u.room && b.key === u.dorm + u.room[0])),
      403,
    )
    item.status = 'done'
    item.doneAt = now
  } else {
    check(u.role === 'k' && ['notices', 'kbx', 'dutyPlan', 'sa'].includes(b.action), 403)
    check(b.version === d.version, 409)
    applySettings(d, b.action, b.data)
  }
  d.version++
  return { version: d.version }
}
function applySettings(d, action, data) {
  if (action === 'kbx') {
    check(Array.isArray(data) && data.length <= 100)
    d.kbx = data.map((x) => {
      check(clean(x?.tt) && clean(x.a, 4000))
      const tt = clean(x.tt),
        a = clean(x.a, 4000)
      const tokens = (tt + ' ' + a).toLowerCase().match(/[а-яёәғқңөұүһіa-z0-9]{3,45}/g) || []
      return {
        custom: true,
        id: clean(x.id, 64),
        tt,
        a,
        k: [...new Set(tokens)].slice(0, 14).join('|') || 'zzzz',
      }
    })
  } else if (action === 'notices') {
    check(Array.isArray(data) && data.length <= 150)
    d.notices = data.map((x) => {
      check(x && typeof x.id === 'string' && Number.isFinite(x.t) && (x.kk || x.ru))
      const n = { id: clean(x.id, 64), t: x.t, pin: Boolean(x.pin) }
      for (const l of ['kk', 'ru'])
        if (x[l]) {
          check(clean(x[l].title) && clean(x[l].body))
          n[l] = { title: clean(x[l].title, 300), body: clean(x[l].body, 5000) }
        }
      return n
    })
  } else if (action === 'dutyPlan') {
    check(data && Object.keys(data).length === Object.keys(d.duty).length)
    for (const key of Object.keys(d.duty)) {
      const plan = data[key]
      const room = (v) => typeof v === 'string' && v[0] === key[1] && /^[1-5]0[1-8]$/.test(v)
      check(
        plan &&
          Array.isArray(plan.away) &&
          plan.away.every(room) &&
          Array.isArray(plan.weeks) &&
          plan.weeks.length <= 100,
      )
      for (const w of plan.weeks)
        check(
          Number.isFinite(w?.start) &&
            Array.isArray(w.items) &&
            w.items.length <= 3 &&
            w.items.every(
              (i) =>
                room(i?.room) &&
                ['kitchen', 'bath', 'corridor'].includes(i.task) &&
                ['planned', 'done'].includes(i.status),
            ),
        )
    }
    d.duty = data
  } else {
    check(data && typeof data.summary === 'string' && data.sentiment && Array.isArray(data.themes))
    d.sa = data
  }
}
export default async function handler(req, res) {
  try {
    guard(req, res)
    const b = req.body || {}
    check(JSON.stringify(b).length < 100000, 413)
    if (req.method === 'GET') {
      return res.status(200).json(await transaction((d) => snapshot(d, current(d, req)), false))
    }
    if (['login', 'register'].includes(b.action)) {
      await authenticate(req, res, b)
      return res.status(200).json({ ok: true })
    }
    if (b.action === 'logout') {
      await transaction((d) => {
        delete d.sessions[sid(req)]
        delete d.drafts[sid(req)]
      })
      cookie(res, '')
      return res.status(200).json({ ok: true })
    }
    const result = await transaction((d) => {
      const u = current(d, req)
      check(limit(d, 'write' + u.login, 80, 60000), 429)
      return mutate(d, u, b, sid(req))
    })
    res.status(200).json(result)
  } catch (e) {
    fail(res, e)
  }
}
