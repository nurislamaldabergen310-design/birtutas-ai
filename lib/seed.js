const DAY = 864e5
const ST = ['new', 'accepted', 'progress', 'resolved']
const CATS = ['electric', 'water', 'furniture', 'cleaning', 'noise', 'other', 'confidential']
const TASKS = ['kitchen', 'bath', 'corridor']
let S,
  mem = null
const ago = (h) => Date.now() - h * 3600e3
function monday(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime() - ((d.getDay() + 6) % 7) * DAY
}
const roomsOf = (dorm, floor) => Array.from({ length: 8 }, (_, i) => `${floor}0${i + 1}`)
function assignWeek(D, key, start) {
  const rooms = roomsOf(key[0], key.slice(1)).filter((r) => !D.away.includes(r))
  const c = Object.fromEntries(rooms.map((r) => [r, 0])),
    last = Object.fromEntries(rooms.map((r) => [r, -1]))
  D.weeks.forEach((w, i) =>
    w.items.forEach((it) => {
      if (it.room in c) {
        c[it.room]++
        last[it.room] = i
      }
    }),
  )
  const used = new Set(),
    items = []
  TASKS.forEach((task) => {
    const r = rooms
      .filter((x) => !used.has(x))
      .sort((a, b) => c[a] - c[b] || last[a] - last[b] || a.localeCompare(b))[0]
    if (r) {
      used.add(r)
      items.push({ task, room: r, status: 'planned' })
    }
  })
  D.weeks.push({ start, items })
}
function regenFuture(key) {
  const D = S.duty[key] || (S.duty[key] = { weeks: [], away: [] })
  const m = monday(Date.now())
  D.weeks = D.weeks.filter((w) => w.start <= m)
  const have = new Set(D.weeks.map((w) => w.start))
  if (!have.has(m)) assignWeek(D, key, m)
  for (let k = 1; k <= 4; k++) assignWeek(D, key, m + k * 7 * DAY)
}
function seed() {
  const mk = (n, cat, urg, desc, floor, room, h, st, extra) =>
    Object.assign(
      {
        id: 'BA-' + String(n).padStart(4, '0'),
        cat,
        urg,
        dept: cat,
        desc,
        floor,
        dorm: 'A',
        room,
        anon: false,
        created: ago(h),
        status: st,
        staff: '',
        conf: false,
        demo: true,
        summary: '',
        source: 'ai',
        history: [{ s: 'new', t: ago(h) }].concat(
          st === 'resolved'
            ? [
                { s: 'accepted', t: ago(h - 1) },
                { s: 'progress', t: ago(h - 3) },
                { s: 'resolved', t: ago(h - Math.min(h - 1, 20)) },
              ]
            : st !== 'new'
              ? [{ s: st, t: ago(h - 2) }]
              : [],
        ),
      },
      extra || {},
    )
  const reqs = [
    mk(1, 'water', 'high', 'Ваннада кран ағып тұр, еденге су жиналды', '2', '214', 30, 'progress'),
    mk(2, 'electric', 'medium', 'Розетка жұмыс істемейді, зарядтау мүмкін емес', '3', '305', 20, 'accepted'),
    mk(3, 'noise', 'low', 'Түнде 1-ден кейін көрші бөлмеде қатты музыка', '3', '306', 9, 'new'),
    mk(4, 'furniture', 'low', 'Үстелдің тартпасы сынған', '1', '112', 60, 'resolved'),
    mk(
      5,
      'confidential',
      'high',
      'Бөлмелес мені үнемі қорлап, заттарымды тастап жібереді. Қорқамын, айтқым келмейді.',
      '2',
      '218',
      4,
      'new',
      {
        anon: true,
        conf: true,
        source: 'conf',
        risk: 'high',
        signals: ['қайталанатын қорлау', 'қорқыныш сезімі', 'мүлікке қол сұғу'],
        summary: 'Бөлмелесінен қайталанатын қысым және қорқыныш туралы.',
      },
    ),
    mk(6, 'electric', 'high', 'Электр щитінен ұшқын шықты, иіс бар', '3', '303', 70, 'resolved'),
    mk(7, 'electric', 'medium', 'Дәліздегі жарық жанбайды', '3', '308', 50, 'resolved'),
    mk(8, 'electric', 'low', 'Лампочка күйіп кетті', '3', '301', 26, 'new'),
    mk(9, 'water', 'medium', 'Батарея жылы емес, бөлме суық', '2', '207', 44, 'progress'),
    mk(10, 'water', 'high', 'Құбыр жарылып, су басып жатыр', '2', '211', 80, 'resolved'),
    mk(11, 'cleaning', 'low', 'Асүйде қоқыс шығарылмаған', '4', '404', 15, 'new'),
    mk(12, 'furniture', 'low', 'Орындық сынған', '4', '402', 90, 'resolved'),
    mk(13, 'noise', 'medium', 'Дәлізде түнде қатты дауыс', '3', '305', 33, 'accepted'),
  ]
  const duty = {}
  const D = { weeks: [], away: [] }
  duty.A3 = D
  const m = monday(Date.now())
  assignWeek(D, 'A3', m - 7 * DAY)
  assignWeek(D, 'A3', m)
  D.weeks[0].items[0].status = 'done'
  D.weeks[0].items[0].doneAt = m - 3 * DAY
  D.weeks[0].items[1].status = 'done'
  D.weeks[0].items[1].doneAt = m - 2 * DAY
  D.weeks[1].items[0].status = 'done'
  D.weeks[1].items[0].doneAt = m + DAY
  const prevS = S
  S = { duty }
  for (const d of ['A', 'B']) for (let f = 1; f <= 5; f++) regenFuture(d + f)
  S = prevS
  return {
    lang: 'kk',
    counter: 13,
    mine: [],
    ratings: {},
    admin: null,
    reqs,
    duty,
    my: { dorm: 'A', floor: '3', room: '305' },
    notices: [
      {
        id: 'n1',
        t: ago(5),
        pin: true,
        kk: {
          title: 'Су өшірілетін уақыт',
          body: 'Ертең 10:00–13:00 аралығында 2-қабатта су өшіріледі: құбыр жөнделеді.',
        },
        ru: {
          title: 'Отключение воды',
          body: 'Завтра с 10:00 до 13:00 на 2 этаже отключат воду: ремонт труб.',
        },
      },
      {
        id: 'n2',
        t: ago(48),
        pin: false,
        kk: {
          title: 'Кезекшілік кестесі жаңарды',
          body: 'Осы аптадан бастап кезекшілік қабат бойынша әділ кезекпен бөлінеді.',
        },
        ru: {
          title: 'График дежурств обновлён',
          body: 'С этой недели дежурства распределяются по этажам справедливо и по очереди.',
        },
      },
    ],
    notes: [],
    seen: 0,
    lf: seedLF(),
    survey: seedSurvey(),
    kbx: [],
  }
}
function seedLF() {
  const it = (n, type, title, desc, place, h, tags) => ({
    id: 'LF-' + String(n).padStart(3, '0'),
    type,
    title,
    desc,
    place,
    contact: type === 'found' ? 'Комендант, 1 этаж' : '',
    t: ago(h),
    status: 'open',
    tags,
    demo: true,
    matches: [],
  })
  return [
    it(
      1,
      'found',
      'Чёрный зарядник Type-C',
      'Чёрный блок питания 65 Вт, провод белый, обмотан изолентой',
      'Кухня, 3 этаж',
      30,
      ['зарядник', 'зарядтағыш', 'charger', 'чёрный'],
    ),
    it(2, 'found', 'Синий зонт', 'Складной зонт тёмно-синего цвета с чёрной ручкой', 'Вахта', 55, [
      'зонт',
      'қолшатыр',
      'синий',
    ]),
    it(
      3,
      'found',
      'Ключи с красным брелоком',
      'Три ключа на кольце, красный брелок в виде сердца',
      'Коридор, 2 этаж',
      20,
      ['ключи', 'кілт', 'брелок', 'красный'],
    ),
    it(
      4,
      'found',
      'Футляр от наушников',
      'Белый футляр для беспроводных наушников, внутри нет наушников',
      'Прачечная',
      8,
      ['наушники', 'футляр', 'құлаққап', 'белый'],
    ),
    it(
      5,
      'lost',
      'Сұр худи',
      'Сұр түсті, сол жағында кішкентай қара логотип, M өлшемі',
      'Асүй немесе кір жуатын бөлме',
      12,
      ['худи', 'сұр', 'серый', 'куртка'],
    ),
    it(
      6,
      'lost',
      'Чёрный кошелёк',
      'Маленький чёрный кошелёк на молнии, внутри студенческий билет',
      'Читальный зал, 2 этаж',
      6,
      ['кошелёк', 'әмиян', 'чёрный', 'билет'],
    ),
  ]
}
function seedSurvey() {
  const R = (p, w, s, c, d, x, u, cm) => ({
    id: Math.random().toString(36).slice(2, 8),
    t: monday(Date.now()),
    p,
    w,
    s,
    c,
    d,
    x,
    u,
    cm,
  })
  return [
    R(
      ['noise', 'neighbors'],
      'commandant',
      '1-3',
      2,
      'no',
      'none',
      'must',
      'Түнде шу көп, комендантқа айтқанмен өзгермейді',
    ),
    R(
      ['water', 'electric'],
      'commandant',
      'week',
      1,
      'idk',
      'none',
      'must',
      'Өтініш статусын білмеймін, не болғаны түсініксіз',
    ),
    R(['noise'], 'chat', '1-3', 3, 'yes', 'none', 'ifconv', ''),
    R(
      ['cleaning', 'neighbors'],
      'commandant',
      '1-3',
      3,
      'no',
      'saw',
      'must',
      'Кезекшілік әділ емес: бір бөлме жиі тазалайды. Бір көрші қорқытады, айтқым келмейді',
    ),
    R(
      ['water'],
      'selfsolve',
      'more',
      2,
      'idk',
      'none',
      'enough',
      'Өзім шешемін, комендант ұзақ жауап береді',
    ),
    R(
      ['furniture', 'electric'],
      'commandant',
      'sameday',
      5,
      'yes',
      'none',
      'ifconv',
      'Ыңғайлы болса қолданамын',
    ),
    R(['noise', 'cleaning'], 'chat', '1-3', 4, 'yes', 'none', 'ifconv', 'Нужен русский язык тоже'),
    R(
      ['water', 'noise'],
      'commandant',
      'week',
      2,
      'no',
      'reported_noeffect',
      'must',
      'Сообщал о давлении, ничего не изменилось. Нужна анонимность',
    ),
    R(['electric'], 'commandant', '1-3', 3, 'idk', 'none', 'ifconv', ''),
    R(
      ['neighbors', 'noise'],
      'selfsolve',
      '1-3',
      3,
      'no',
      'nosay',
      'distrust',
      'ЖИ-ге сенбеймін, адам керек',
    ),
    R(['cleaning'], 'chat', 'sameday', 4, 'yes', 'none', 'ifconv', 'График уборки должен быть понятным'),
    R(
      ['water', 'electric', 'noise'],
      'commandant',
      'week',
      1,
      'no',
      'none',
      'must',
      'Су жиі өшеді, ескерту жоқ',
    ),
    R(['noise'], 'commandant', '1-3', 3, 'idk', 'none', 'ifconv', ''),
    R(['furniture'], 'commandant', '1-3', 4, 'yes', 'resolved', 'ifconv', 'Хабарлағанда тез көмектесті'),
  ]
}
export { seed, CATS, ST }
