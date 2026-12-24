import http from 'node:http'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import campus from './api/campus.js'
import ai from './api/ai.js'
if (fs.existsSync('.env')) process.loadEnvFile('.env')
fs.mkdirSync('.data', { recursive: true, mode: 0o700 })
const file = '.data/access.env'
if (!fs.existsSync(file))
  fs.writeFileSync(
    file,
    ['STUDENT_PASSWORD', 'MODERATOR_PASSWORD', 'SPECIALIST_PASSWORD', 'INVITE_CODE']
      .map((k) => k + '=' + randomBytes(12).toString('base64url'))
      .join('\n'),
    { mode: 0o600 },
  )
process.loadEnvFile(file)
const port = Number(process.env.PORT || 4321)
const headers = JSON.parse(fs.readFileSync('vercel.json')).headers[0].headers
http
  .createServer(async (req, res) => {
    for (const { key, value } of headers) res.setHeader(key, value)
    res.status = (n) => {
      res.statusCode = n
      return res
    }
    res.json = (data) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host)) return res.status(403).end()
    if (['/', '/index.html', '/app.js', '/privacy.js', '/knowledge.js', '/login.css'].includes(req.url)) {
      const path = req.url === '/' ? '/index.html' : req.url
      res.setHeader(
        'Content-Type',
        (path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html') +
          '; charset=utf-8',
      )
      return res.end(fs.readFileSync('public' + path))
    }
    const route = req.url === '/api/campus' ? campus : req.url === '/api/ai' ? ai : null
    if (!route) return res.status(404).end()
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 120000) return res.status(413).end()
      }
      req.body = raw ? JSON.parse(raw) : {}
      await route(req, res)
    } catch {
      res.status(400).end()
    }
  })
  .listen(port, '127.0.0.1', () =>
    console.log('BIRTUTAS AI  http://127.0.0.1:' + port + '  ·  Пароли в .data/access.env'),
  )
