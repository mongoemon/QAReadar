// HTTP for the cURL tab. Node's own client, so — like curl — there is no CORS, no forbidden
// headers and no cookie jar. The renderer is not trusted: every request is checked here.
const http = require('node:http')
const https = require('node:https')
const zlib = require('node:zlib')
const { fileURLToPath } = require('node:url')

/** Keep in step with src/lib/curl/send.ts. */
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024
const MAX_TIMEOUT_MS = 10 * 60 * 1000
const MAX_REDIRECTS = 10
const METHOD = /^[A-Z][A-Z0-9-]{0,19}$/
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const DECODERS = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }

class HttpError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function parseUrl(value, base) {
  const url = new URL(value, base)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new HttpError('network', `Unsupported protocol: ${url.protocol}`)
  return url
}

const isHeader = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((part) => typeof part === 'string')

function validate(wire) {
  const valid =
    wire !== null && typeof wire === 'object' &&
    typeof wire.url === 'string' && METHOD.test(wire.method) &&
    Array.isArray(wire.headers) && wire.headers.every(isHeader) &&
    (wire.body === null || typeof wire.body === 'string') &&
    Number.isFinite(wire.timeoutMs) && wire.timeoutMs > 0
  if (!valid) throw new HttpError('network', 'Invalid request')
  return { ...wire, url: parseUrl(wire.url), timeoutMs: Math.min(Math.ceil(wire.timeoutMs), MAX_TIMEOUT_MS) }
}

/** Repeated names become arrays; curl's usual headers are filled in when absent. */
function headerObject(pairs, body) {
  const headers = new Map()
  for (const [name, value] of pairs) {
    const key = name.toLowerCase()
    const seen = headers.get(key)
    headers.set(key, seen ? [seen[0], [seen[1], value].flat()] : [name, value])
  }
  const fallback = (name, value) => {
    if (!headers.has(name.toLowerCase())) headers.set(name.toLowerCase(), [name, value])
  }
  fallback('Accept', '*/*')
  fallback('User-Agent', 'QAReadar')
  if (body !== null) fallback('Content-Length', Buffer.byteLength(body))
  return Object.fromEntries(headers.values())
}

function readBody(response) {
  const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase()
  const decoder = Object.hasOwn(DECODERS, encoding) ? DECODERS[encoding]() : null
  const stream = decoder ? response.pipe(decoder) : response
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    const done = (truncated) => resolve({ body: new Uint8Array(Buffer.concat(chunks)), truncated })
    stream.on('data', (chunk) => {
      const room = MAX_RESPONSE_BYTES - size
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk)
      size += Math.min(chunk.length, room)
      if (chunk.length > room) {
        done(true)
        response.destroy()
      }
    })
    stream.on('end', () => done(false))
    // A HEAD reply has a content-encoding but nothing to decompress.
    stream.on('error', (error) => (error.code === 'Z_BUF_ERROR' && size === 0 ? done(false) : reject(error)))
    response.on('error', reject)
    response.on('aborted', () => reject(new HttpError('network', 'Connection closed early')))
  })
}

function open(request, signal) {
  const client = request.url.protocol === 'https:' ? https : http
  const options = {
    method: request.method,
    headers: headerObject(request.headers, request.body),
    rejectUnauthorized: !request.insecure,
    signal,
  }
  return new Promise((resolve, reject) => {
    const outgoing = client.request(request.url, options, resolve)
    outgoing.on('error', reject)
    outgoing.end(request.body ?? undefined)
  })
}

/** The request after a redirect: 301–303 turn into GET, and secrets stay with their host. */
function redirected(request, status, location) {
  const url = parseUrl(location, request.url)
  const toGet = status === 303 ? request.method !== 'HEAD' : (status === 301 || status === 302) && request.method === 'POST'
  const dropped = new Set(['host'])
  if (url.origin !== request.url.origin) for (const name of ['authorization', 'cookie', 'proxy-authorization']) dropped.add(name)
  if (toGet) for (const name of ['content-type', 'content-length']) dropped.add(name)
  return {
    ...request,
    url,
    method: toGet ? 'GET' : request.method,
    body: toGet ? null : request.body,
    headers: request.headers.filter(([name]) => !dropped.has(name.toLowerCase())),
  }
}

const rawPairs = (raw) =>
  Array.from({ length: raw.length / 2 }, (_, i) => [raw[i * 2].toLowerCase(), raw[i * 2 + 1]])

async function exchange(request, signal, hops = 0) {
  const response = await open(request, signal)
  const { statusCode: status, headers } = response
  if (request.followRedirects && REDIRECTS.has(status) && headers.location) {
    response.destroy()
    if (hops >= MAX_REDIRECTS) throw new HttpError('redirect', 'Too many redirects')
    return exchange(redirected(request, status, headers.location), signal, hops + 1)
  }
  const head = { status, statusText: response.statusMessage ?? '', headers: rawPairs(response.rawHeaders), url: request.url.href }
  return { ...head, ...(await readBody(response)) }
}

/** Never rejects: the result crosses IPC as plain data. */
async function send(wire, signal) {
  const started = performance.now()
  let timeout
  try {
    const request = validate(wire)
    timeout = AbortSignal.timeout(request.timeoutMs)
    const response = await exchange(request, AbortSignal.any([signal, timeout]))
    return { ok: true, response: { ...response, durationMs: performance.now() - started } }
  } catch (error) {
    if (signal.aborted) return { ok: false, code: 'cancelled', message: '' }
    if (timeout?.aborted) return { ok: false, code: 'timeout', message: '' }
    return { ok: false, code: error instanceof HttpError ? error.code : 'network', message: String(error.message) }
  }
}

/** The file behind a file: URL, comparable on this OS (Windows paths ignore case). */
function filePath(address) {
  const url = new URL(address)
  if (url.protocol !== 'file:') return null
  url.hash = ''
  url.search = ''
  const path = fileURLToPath(url)
  return process.platform === 'win32' ? path.toLowerCase() : path
}

/** Only the app's own page, in the top frame, may ask — not a preview iframe or another site. */
function isAllowedSender(event, appUrl) {
  const frame = event.senderFrame
  return Boolean(frame) && frame === event.sender.mainFrame && filePath(frame.url) === filePath(appUrl)
}

function registerHttp(ipcMain, appUrl) {
  const running = new Map()
  ipcMain.handle('http:send', async (event, id, wire) => {
    if (!isAllowedSender(event, appUrl)) return { ok: false, code: 'network', message: 'Not allowed' }
    const controller = new AbortController()
    running.set(id, controller)
    try {
      return await send(wire, controller.signal)
    } finally {
      running.delete(id)
    }
  })
  ipcMain.on('http:abort', (event, id) => {
    if (isAllowedSender(event, appUrl)) running.get(id)?.abort()
  })
}

module.exports = { send, isAllowedSender, registerHttp }
