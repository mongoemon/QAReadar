/// <reference types="node" />
// The desktop app's HTTP client (electron/http.cjs), against a real local server.
import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { WireRequest } from './request'

const { send, isAllowedSender } = createRequire(import.meta.url)('../../../electron/http.cjs')

let server: Server
let other: Server
let base = ''
let otherBase = ''

const listen = async (target: Server): Promise<string> => {
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(target.address() as AddressInfo).port}`
}

beforeAll(async () => {
  other = createServer((req, res) => void res.end(JSON.stringify(req.headers)))
  otherBase = await listen(other)
  server = createServer((req, res) => {
    if (req.url === '/moved') return void res.writeHead(302, { location: '/echo' }).end()
    if (req.url === '/away') return void res.writeHead(307, { location: `${otherBase}/` }).end()
    if (req.url === '/loop') return void res.writeHead(302, { location: '/loop' }).end()
    if (req.url === '/gzip') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('squeezed'))
    if (req.url === '/big') return void res.end(new Uint8Array(11 * 1024 * 1024))
    if (req.url === '/slow') return
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => (body += chunk))
    req.on('end', () => {
      res.writeHead(200, { 'set-cookie': ['a=1', 'b=2'] })
      res.end(JSON.stringify({ method: req.method, headers: req.headers, body }))
    })
  })
  base = await listen(server)
})

afterAll(() => {
  server.closeAllConnections()
  server.close()
  other.close()
})

const wire = (path: string, patch: Partial<WireRequest> = {}): WireRequest => ({
  method: 'GET', url: `${base}${path}`, headers: [], body: null, followRedirects: false, insecure: false, timeoutMs: 2000, ...patch,
})
const run = (request: unknown, signal = new AbortController().signal) => send(request, signal)
const text = (result: { response: { body: Uint8Array } }) => new TextDecoder().decode(result.response.body)
const json = (result: { response: { body: Uint8Array } }) => JSON.parse(text(result))

describe('desktop http', () => {
  it('sends headers a browser would refuse, and a body with GET', async () => {
    const result = await run(wire('/echo', { headers: [['Cookie', 'x=1'], ['Origin', 'http://o.test']], body: 'héllo' }))
    expect(json(result)).toMatchObject({ method: 'GET', body: 'héllo', headers: { cookie: 'x=1', origin: 'http://o.test', accept: '*/*', 'user-agent': 'QAReadar' } })
    expect(result.response.headers.filter(([name]: [string]) => name === 'set-cookie')).toHaveLength(2)
  })

  it('follows redirects only when asked, like curl', async () => {
    expect((await run(wire('/moved'))).response.status).toBe(302)
    const followed = await run(wire('/moved', { method: 'POST', body: 'a=1', followRedirects: true }))
    expect(json(followed)).toMatchObject({ method: 'GET', body: '' })
    expect(followed.response.url).toBe(`${base}/echo`)
    expect(await run(wire('/loop', { followRedirects: true }))).toMatchObject({ ok: false, code: 'redirect' })
  })

  it('does not carry credentials to another host', async () => {
    const headers: Array<[string, string]> = [['Authorization', 'secret'], ['Cookie', 'x=1'], ['X-Keep', '1']]
    const result = json(await run(wire('/away', { followRedirects: true, headers })))
    expect(result['x-keep']).toBe('1')
    expect(result.authorization).toBeUndefined()
    expect(result.cookie).toBeUndefined()
  })

  it('decompresses and caps the body, and copes with HEAD', async () => {
    expect(text(await run(wire('/gzip')))).toBe('squeezed')
    expect(await run(wire('/gzip', { method: 'HEAD' }))).toMatchObject({ ok: true })
    const big = await run(wire('/big'))
    expect(big.response.truncated).toBe(true)
    expect(big.response.body.length).toBe(10 * 1024 * 1024)
  })

  it('reports timeout, cancel and refused input', async () => {
    expect(await run(wire('/slow', { timeoutMs: 50 }))).toMatchObject({ ok: false, code: 'timeout' })
    const controller = new AbortController()
    const pending = run(wire('/slow'), controller.signal)
    controller.abort()
    expect(await pending).toMatchObject({ ok: false, code: 'cancelled' })
    const bad = [null, wire('/', { url: 'file:///etc/passwd' }), wire('/', { headers: [['A', 'x\r\nB: 1']] }), wire('/', { method: 'G T' })]
    for (const request of bad) expect(await run(request)).toMatchObject({ ok: false, code: 'network' })
  })

  it('only listens to the app’s own top frame', () => {
    const app = 'file:///C:/app/dist/index.html'
    const frame = (url: string) => ({ url })
    const event = (senderFrame: object, mainFrame = senderFrame) => ({ senderFrame, sender: { mainFrame } })
    expect(isAllowedSender(event(frame(`${app}#x`)), app)).toBe(true)
    expect(isAllowedSender(event(frame('https://evil.test/')), app)).toBe(false)
    expect(isAllowedSender(event(frame(app), frame(app)), app)).toBe(false)
    expect(isAllowedSender(event(frame('file:///C:/app/dist/other.html')), app)).toBe(false)
    // Chromium spells the drive letter its own way.
    const spelled = 'file:///c:/app/dist/index.html'
    expect(isAllowedSender(event(frame(spelled)), app)).toBe(process.platform === 'win32')
  })
})
