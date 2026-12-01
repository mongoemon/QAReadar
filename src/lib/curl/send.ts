// Put a request on the wire: the desktop bridge (Node, like curl) or the browser's fetch (CORS applies).
import type { WireRequest } from './request'

/** Keep in step with electron/http.cjs. */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024

export interface HttpResponse {
  readonly status: number
  readonly statusText: string
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly body: Uint8Array
  readonly truncated: boolean
  readonly durationMs: number
  /** After redirects. */
  readonly url: string
}

export type SendErrorCode = 'network' | 'timeout' | 'cancelled' | 'redirect'

export class SendError extends Error {
  readonly code: SendErrorCode

  constructor(code: SendErrorCode, message = '') {
    super(message)
    this.name = 'SendError'
    this.code = code
  }
}

type BridgeResult =
  | { readonly ok: true; readonly response: HttpResponse }
  | { readonly ok: false; readonly code: SendErrorCode; readonly message: string }

interface DesktopBridge {
  http(id: string, request: WireRequest): Promise<BridgeResult>
  abort(id: string): void
}

const bridge = (): DesktopBridge | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { qaDesktop?: DesktopBridge }).qaDesktop

export const isDesktop = (): boolean => bridge() !== undefined

let nextId = 0

async function sendDesktop(desktop: DesktopBridge, request: WireRequest, signal: AbortSignal): Promise<HttpResponse> {
  const id = `${Date.now()}-${++nextId}`
  const abort = (): void => desktop.abort(id)
  signal.addEventListener('abort', abort)
  try {
    const result = await desktop.http(id, request)
    if (!result.ok) throw new SendError(result.code, result.message)
    return result.response
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

async function readCapped(response: Response): Promise<{ body: Uint8Array; truncated: boolean }> {
  const chunks: Uint8Array[] = []
  let size = 0
  let truncated = false
  const reader = response.body?.getReader()
  while (reader && !truncated) {
    const { done, value } = await reader.read()
    if (done) break
    const room = MAX_RESPONSE_BYTES - size
    truncated = value.length > room
    const chunk = truncated ? value.subarray(0, room) : value
    chunks.push(chunk)
    size += chunk.length
    if (truncated) await reader.cancel()
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return { body, truncated }
}

const bodyless = (method: string): boolean => method === 'GET' || method === 'HEAD'

const fetchOptions = (request: WireRequest, signal: AbortSignal): RequestInit => ({
  method: request.method,
  headers: request.headers.map(([name, value]): [string, string] => [name, value]),
  body: bodyless(request.method) ? undefined : (request.body ?? undefined),
  redirect: request.followRedirects ? 'follow' : 'manual',
  // Only what the request itself says: never the browser's own cookies.
  credentials: 'omit',
  cache: 'no-store',
  signal,
})

async function sendFetch(request: WireRequest, signal: AbortSignal): Promise<HttpResponse> {
  const started = performance.now()
  const timeout = AbortSignal.timeout(request.timeoutMs)
  try {
    const response = await fetch(request.url, fetchOptions(request, AbortSignal.any([signal, timeout])))
    // A page cannot read a redirect it did not follow.
    if (response.type === 'opaqueredirect') throw new SendError('redirect')
    const { body, truncated } = await readCapped(response)
    const { status, statusText } = response
    const durationMs = performance.now() - started
    return { status, statusText, headers: [...response.headers], body, truncated, durationMs, url: response.url || request.url }
  } catch (error) {
    if (error instanceof SendError) throw error
    if (signal.aborted) throw new SendError('cancelled')
    if (timeout.aborted) throw new SendError('timeout')
    throw new SendError('network', error instanceof Error ? error.message : String(error))
  }
}

export function sendRequest(request: WireRequest, signal: AbortSignal): Promise<HttpResponse> {
  const desktop = bridge()
  return desktop ? sendDesktop(desktop, request, signal) : sendFetch(request, signal)
}

export interface WebLimit {
  readonly code: 'headers' | 'insecure' | 'getBody'
  readonly detail: string
}

/** Header names a page is not allowed to set; fetch drops them without a word. */
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i

/** Ways this request will differ from real curl when sent from a web page. */
export function webLimits(request: WireRequest): WebLimit[] {
  if (isDesktop()) return []
  const dropped = request.headers.map(([name]) => name).filter((name) => FORBIDDEN.test(name))
  const limits: WebLimit[] = []
  if (dropped.length > 0) limits.push({ code: 'headers', detail: dropped.join(', ') })
  if (request.insecure) limits.push({ code: 'insecure', detail: '' })
  if (request.body !== null && bodyless(request.method)) limits.push({ code: 'getBody', detail: request.method })
  return limits
}

const headerValue = (response: HttpResponse, name: string): string =>
  response.headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? ''

function decoderFor(charset: string): TextDecoder {
  try {
    return new TextDecoder(charset)
  } catch {
    // An unknown charset label: UTF-8 is the best guess.
    return new TextDecoder()
  }
}

/** The body as text, or null when it is binary. */
export function decodeBody(response: HttpResponse): string | null {
  const charset = /charset="?([^\s;"]+)/i.exec(headerValue(response, 'content-type'))?.[1] ?? 'utf-8'
  if (!/^utf-16/i.test(charset) && response.body.subarray(0, 8192).includes(0)) return null
  return decoderFor(charset).decode(response.body)
}
