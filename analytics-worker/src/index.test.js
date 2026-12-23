import { describe, expect, it } from 'vitest'
import worker, { parseEvent } from './index.js'

const valid = { id: '3f2a9c1e-7b64-4d2a-9e10-aa11bb22cc33', tool: 'json', platform: 'Web', version: '1.10.0' }

/** Just enough of D1 for these queries: remembers the bound values of every INSERT. */
function fakeDb() {
  const inserted = []
  return {
    inserted,
    prepare: (sql) => ({
      bind: (...values) => ({
        run: async () => void inserted.push({ sql, values }),
        all: async () => ({ results: [{ users: 3, day: '2026-12-23', tool: 'json', opens: 5, platform: 'Web', version: '1.10.0' }] }),
      }),
    }),
  }
}

const post = (body, env) => worker.fetch(new Request('https://s.example/e', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), env)

describe('parseEvent', () => {
  it('accepts the documented payload and keeps only its four fields', () => {
    expect(parseEvent({ ...valid, extra: 'ignored', name: 'x' })).toEqual(valid)
  })

  it.each([
    ['unknown tool', { ...valid, tool: 'hack' }],
    ['unknown platform', { ...valid, platform: 'Mobile' }],
    ['short id', { ...valid, id: 'abc' }],
    ['id with odd characters', { ...valid, id: "x'; DROP TABLE usage;--" }],
    ['long version', { ...valid, version: '1'.repeat(40) }],
    ['missing field', { id: valid.id, tool: 'json' }],
    ['not an object', 'json'],
    ['null', null],
  ])('rejects %s', (_name, event) => {
    expect(parseEvent(event)).toBeNull()
  })
})

describe('POST /e', () => {
  it('stores one row for a valid event, dated by the server', async () => {
    const DB = fakeDb()
    const res = await post(valid, { DB })
    expect(res.status).toBe(204)
    expect(DB.inserted).toHaveLength(1)
    expect(DB.inserted[0].sql).toMatch(/INSERT OR IGNORE/)
    const [day, ...rest] = DB.inserted[0].values
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(rest).toEqual([valid.id, valid.tool, valid.platform, valid.version])
  })

  it('answers 400 and stores nothing for bad JSON or an invalid event', async () => {
    const DB = fakeDb()
    expect((await post('{nope', { DB })).status).toBe(400)
    expect((await post({ ...valid, tool: 'x' }, { DB })).status).toBe(400)
    expect(DB.inserted).toHaveLength(0)
  })

  it('answers 413 for an oversized body', async () => {
    expect((await post('x'.repeat(2000), { DB: fakeDb() })).status).toBe(413)
  })

  it('answers the CORS preflight', async () => {
    const res = await worker.fetch(new Request('https://s.example/e', { method: 'OPTIONS' }), { DB: fakeDb() })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})

describe('GET /stats', () => {
  const get = (token, env) => worker.fetch(new Request('https://s.example/stats?days=7', { headers: token ? { Authorization: `Bearer ${token}` } : {} }), env)

  it('refuses without the right token, and when no token is configured', async () => {
    expect((await get(undefined, { DB: fakeDb(), STATS_TOKEN: 'secret' })).status).toBe(401)
    expect((await get('wrong', { DB: fakeDb(), STATS_TOKEN: 'secret' })).status).toBe(401)
    expect((await get('', { DB: fakeDb() })).status).toBe(401)
  })

  it('returns the summary to the owner', async () => {
    const res = await get('secret', { DB: fakeDb(), STATS_TOKEN: 'secret' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.days).toBe(7)
    expect(body.uniqueUsers).toBe(3)
    expect(Object.keys(body)).toEqual(['since', 'days', 'uniqueUsers', 'perDay', 'perTool', 'perPlatform', 'perVersion'])
  })
})

describe('routing', () => {
  it('404s anything else', async () => {
    expect((await worker.fetch(new Request('https://s.example/other'), { DB: fakeDb() })).status).toBe(404)
  })
})
