// Серверная функция Vercel: /api/ai
// Хранит ключ Claude API на сервере и пересылает запросы сайта в Anthropic.
// Ключ задаётся в Vercel: Settings → Environment Variables → ANTHROPIC_API_KEY

const uniq = a => [...new Set(a.filter(Boolean))];
// Если первая модель недоступна для аккаунта, пробуем следующую
const MODELS = {
  quick: uniq([process.env.MODEL_QUICK, 'claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-4-5']),
  default: uniq([process.env.MODEL_DEFAULT, 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'])
};
const MAX_TOKENS_LIMIT = 1500; // защита бюджета

async function callAnthropic(key, payload) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key.trim(),
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(payload)
  });
  let data;
  try { data = await r.json(); } catch (e) { data = { error: { message: 'bad response from Anthropic' } }; }
  return { status: r.status, data };
}

export default async function handler(req, res) {
  const key = process.env.ANTHROPIC_API_KEY;

  // Проверка из сайта: работает ли ИИ
  if (req.method === 'GET') {
    return res.status(200).json({ ok: Boolean(key && key.trim()) });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method not allowed' });
  }
  if (!key || !key.trim()) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  if (!body || !Array.isArray(body.messages) || !body.messages.length) {
    return res.status(400).json({ error: 'messages required' });
  }

  const base = {
    max_tokens: Math.min(Number(body.max_tokens) || 900, MAX_TOKENS_LIMIT),
    messages: body.messages
  };
  if (body.system) base.system = String(body.system);
  if (Array.isArray(body.tools) && body.tools.length) base.tools = body.tools;

  const models = MODELS[body.tier] || MODELS.quick;
  let last = null;
  try {
    for (const model of models) {
      last = await callAnthropic(key, { ...base, model });
      const notFound = last.status === 404 || (last.data && last.data.error && last.data.error.type === 'not_found_error');
      if (!notFound) break;
      console.warn('Model not available, trying next:', model);
    }
    if (last.status !== 200) console.error('Anthropic error', last.status, JSON.stringify(last.data));
    return res.status(last.status).json(last.data);
  } catch (e) {
    console.error('Request failed', e);
    return res.status(502).json({ error: 'upstream request failed: ' + String(e && e.message || e) });
  }
}
