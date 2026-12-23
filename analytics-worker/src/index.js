// QAReadar opt-in usage statistics: a Cloudflare Worker + D1.
//   POST /e      records "this anonymous id opened this tool today" (one row per day/id/tool)
//   GET  /stats  summary for the owner; needs  Authorization: Bearer <STATS_TOKEN>
// It never reads the client's IP address or user agent, and stores nothing but the five columns
// in schema.sql. Matches the app side in src/lib/usage.ts and the promise in docs/PRIVACY.md.

const TOOLS = new Set(['markdown', 'text', 'json', 'locator', 'merge', 'pdf', 'curl', 'youtube'])
const PLATFORMS = new Set(['Web', 'Desktop'])
const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/
const VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,20}$/
const MAX_BODY_BYTES = 1024
const MAX_DAYS = 365

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

const empty = (status) => new Response(null, { status, headers: CORS })

/** The event, or null when anything about it is off. Unknown fields are ignored, never stored. */
export function parseEvent(raw) {
  if (typeof raw !== 'object' || raw === null) return null
  const { id, tool, platform, version } = raw
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return null
  if (typeof tool !== 'string' || !TOOLS.has(tool)) return null
  if (typeof platform !== 'string' || !PLATFORMS.has(platform)) return null
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) return null
  return { id, tool, platform, version }
}

function sameText(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function record(request, env) {
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return empty(413)
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    return empty(400)
  }
  const event = parseEvent(raw)
  if (!event) return empty(400)
  const day = new Date().toISOString().slice(0, 10)
  await env.DB.prepare('INSERT OR IGNORE INTO usage (day, id, tool, platform, version) VALUES (?, ?, ?, ?, ?)')
    .bind(day, event.id, event.tool, event.platform, event.version)
    .run()
  return empty(204)
}

async function summary(request, env) {
  const token = env.STATS_TOKEN
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '')
  if (!token || !sameText(given, token)) return empty(401)

  const asked = Number(new URL(request.url).searchParams.get('days'))
  const days = Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_DAYS) : 30
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
  const rows = async (sql) => (await env.DB.prepare(sql).bind(since).all()).results

  const [perDay, perTool, perPlatform, perVersion, total] = await Promise.all([
    rows('SELECT day, COUNT(DISTINCT id) AS users FROM usage WHERE day >= ? GROUP BY day ORDER BY day'),
    rows('SELECT tool, COUNT(DISTINCT id) AS users, COUNT(*) AS opens FROM usage WHERE day >= ? GROUP BY tool ORDER BY users DESC'),
    rows('SELECT platform, COUNT(DISTINCT id) AS users FROM usage WHERE day >= ? GROUP BY platform ORDER BY users DESC'),
    rows('SELECT version, COUNT(DISTINCT id) AS users FROM usage WHERE day >= ? GROUP BY version ORDER BY users DESC'),
    rows('SELECT COUNT(DISTINCT id) AS users FROM usage WHERE day >= ?'),
  ])
  return json({ since, days, uniqueUsers: total[0]?.users ?? 0, perDay, perTool, perPlatform, perVersion })
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (request.method === 'OPTIONS') return empty(204)
    try {
      if (pathname === '/e' && request.method === 'POST') return await record(request, env)
      if (pathname === '/stats' && request.method === 'GET') return await summary(request, env)
    } catch {
      return empty(500)
    }
    return empty(404)
  },
}
