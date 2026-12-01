import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WireRequest } from './request'
import { MAX_RESPONSE_BYTES, SendError, decodeBody, sendRequest, webLimits } from './send'

const wire = (patch: Partial<WireRequest> = {}): WireRequest => ({
  method: 'GET', url: 'https://a.test/', headers: [], body: null, followRedirects: false, insecure: false, timeoutMs: 1000, ...patch,
})
const signal = (): AbortSignal => new AbortController().signal
const failure = (promise: Promise<unknown>): Promise<string> =>
  promise.then(() => 'ok', (error: SendError) => error.code)

afterEach(() => vi.unstubAllGlobals())

describe('sendRequest in a browser', () => {
  it('passes the request to fetch and collects the response', async () => {
    const fetch = vi.fn(async () => new Response('hi', { status: 201, statusText: 'Created', headers: { 'X-A': '1' } }))
    vi.stubGlobal('fetch', fetch)
    const response = await sendRequest(wire({ method: 'POST', body: 'x', headers: [['A', '1']], followRedirects: true }), signal())
    expect(fetch).toHaveBeenCalledWith('https://a.test/', expect.objectContaining({ method: 'POST', body: 'x', headers: [['A', '1']], redirect: 'follow', credentials: 'omit' }))
    expect(response).toMatchObject({ status: 201, statusText: 'Created', truncated: false })
    expect(response.headers).toContainEqual(['x-a', '1'])
    expect(decodeBody(response)).toBe('hi')
  })

  it('cuts a huge body off', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(MAX_RESPONSE_BYTES + 5)))
    const response = await sendRequest(wire(), signal())
    expect(response.truncated).toBe(true)
    expect(response.body.length).toBe(MAX_RESPONSE_BYTES)
  })

  it('explains why a request failed', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    expect(await failure(sendRequest(wire(), signal()))).toBe('network')
    vi.stubGlobal('fetch', async () => ({ type: 'opaqueredirect' }))
    expect(await failure(sendRequest(wire(), signal()))).toBe('redirect')
    const cancelled = new AbortController()
    cancelled.abort()
    vi.stubGlobal('fetch', async () => { throw new DOMException('x', 'AbortError') })
    expect(await failure(sendRequest(wire(), cancelled.signal))).toBe('cancelled')
  })

  it('lists what the browser will not do', () => {
    expect(webLimits(wire({ headers: [['Cookie', 'a=1'], ['X-Ok', '1'], ['Host', 'b']], insecure: true, body: 'x' }))).toEqual([
      { code: 'headers', detail: 'Cookie, Host' }, { code: 'insecure', detail: '' }, { code: 'getBody', detail: 'GET' },
    ])
    expect(webLimits(wire())).toEqual([])
  })
})

describe('sendRequest in the desktop app', () => {
  const response = { status: 200, statusText: 'OK', headers: [], body: new Uint8Array(), truncated: false, durationMs: 1, url: 'https://a.test/' }

  it('goes through the bridge, with no browser limits', async () => {
    const http = vi.fn(async () => ({ ok: true, response }))
    vi.stubGlobal('window', { qaDesktop: { http, abort: vi.fn() } })
    expect(await sendRequest(wire(), signal())).toBe(response)
    expect(webLimits(wire({ insecure: true }))).toEqual([])
  })

  it('forwards cancel and reports the bridge error', async () => {
    const abort = vi.fn()
    const controller = new AbortController()
    const http = vi.fn(async () => {
      controller.abort()
      return { ok: false, code: 'cancelled', message: '' }
    })
    vi.stubGlobal('window', { qaDesktop: { http, abort } })
    expect(await failure(sendRequest(wire(), controller.signal))).toBe('cancelled')
    expect(abort).toHaveBeenCalledTimes(1)
  })
})

describe('decodeBody', () => {
  const of = (bytes: number[], type: string) => decodeBody({ status: 200, statusText: '', headers: [['content-type', type]], body: new Uint8Array(bytes), truncated: false, durationMs: 0, url: '' })

  it('honours the charset and detects binary content', () => {
    expect(of([0xa1], 'text/plain; charset=tis-620')).toBe('ก')
    expect(of([0x68], 'text/plain; charset=nope')).toBe('h')
    expect(of([0x89, 0x00, 0x01], 'image/png')).toBeNull()
  })
})
