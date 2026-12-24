import { payload } from '../lib/assistant.js'
import { guard, current, limit, check, fail } from '../lib/auth.js'
import { transaction } from '../lib/store.js'
// Серверная функция Vercel: /api/ai
// Хранит ключ Claude API на сервере и пересылает запросы сайта в Anthropic.
// Ключ задаётся в Vercel: Settings → Environment Variables → ANTHROPIC_API_KEY

const uniq = (a) => [...new Set(a.filter(Boolean))]
// Если первая модель недоступна для аккаунта, пробуем следующую
const MODELS = {
  quick: uniq([process.env.MODEL_QUICK, 'claude-haiku-4-5', 'claude-haiku-5-5', 'claude-sonnet-4-5']),
  default: uniq([
    process.env.MODEL_DEFAULT,
    'claude-haiku-4-5',
    'claude-haiku-5-5',
    'claude-sonnet-4-5',
    'claude-sonnet-5-5',
  ]),
}

async function callAnthropic(key, payload) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key.trim(),
      'anthropic-version': '2023-06-01',
    },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify(payload),
  })
  let data
  try {
    data = await r.json()
  } catch (e) {
    data = { error: { message: 'bad response from Anthropic' } }
  }
  return { status: r.status, data }
}

export default async function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY
  const body = req.body || {}
  let base
  try {
    guard(req, res)
    check(JSON.stringify(req.body || {}).length < 48000, 413)
    const post = req.method === 'POST'
    const allowed = await transaction(
      (d) => {
        const user = current(d, req)
        if (post && key) base = payload(body, user, d.kbx)
        return (
          !post ||
          !key ||
          (limit(d, 'ai:' + user.login, 12, 60000) &&
            limit(d, 'aiTotal', Number(process.env.AI_DAILY_LIMIT || 100), 86400000))
        )
      },
      post && Boolean(key),
    )
    check(allowed, 429)
  } catch (e) {
    return fail(res, e)
  }

  // Проверка из сайта: работает ли ИИ
  if (req.method === 'GET') {
    return res.status(200).json({ ok: Boolean(key && key.trim()) })
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' })
  }
  if (!key || !key.trim()) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set' })
  }

  const models = body.tier === 'default' ? MODELS.default : MODELS.quick
  let last = null
  try {
    for (const model of models) {
      last = await callAnthropic(key, { ...base, model })
      const notFound =
        last.status === 404 || (last.data && last.data.error && last.data.error.type === 'not_found_error')
      if (!notFound) break
      console.warn('Model not available, trying next:', model)
    }
    if (last.status !== 200) return res.status(502).json({ error: 'Claude unavailable' })
    return res.status(last.status).json(last.data)
  } catch (e) {
    console.error('Claude unavailable', e.name)
    return res.status(502).json({ error: 'upstream request failed' })
  }
}
