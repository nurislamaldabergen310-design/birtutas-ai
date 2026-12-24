// The browser previews the same redactions that the server applies before storing a ticket.
export const CONF_RE =
  /булл|қорла|қорқыт|жәбірле|ұрып|ұрды|қысым көрсет|бопсала|унижа|оскорб|угрож|угроз|издева|избива|избил|травл|харас|насили|боюсь|қорқамын|домогат|шантаж|суицид/i
export const anonymousIntent = /аноним|жасырын|аты[мң]?ды көрсетпе|без имени|не указывай (?:мо[иёе] )?имя/i
export function redact(value, user, hideRoom = true) {
  const marker = '•••'
  let out = String(value || '')
    .normalize('NFKC')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, marker)
    .replace(/(?:\+?\d[\s().-]*){7,15}/g, marker + ' ')
    .replace(/@[\p{L}\d_.-]+/gu, marker)
  const names = [user.login, user.name, ...user.name.split(/\s+/).filter((v) => v.length >= 3)]
  for (const value of names) {
    const escaped = value.normalize('NFKC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp('(?<![\\p{L}\\d])' + escaped + '(?![\\p{L}\\d])', 'giu'), marker)
  }
  if (hideRoom) out = out.replace(/(?:[ABАВ][- ]?)?\d{3,4}/gi, marker)
  return out.trim()
}
export function privateTicket(x, user) {
  const show = x.shareLocation === true
  return {
    ...x,
    anon: true,
    shareLocation: show,
    desc: redact(x.desc, user, !show),
    summary: '',
    question: '',
    contact: '',
    room: show ? redact(x.room, user, false) : '',
    floor: show ? x.floor : '',
    dorm: show ? x.dorm : '',
  }
}
