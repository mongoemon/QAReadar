// The editable form of a request, and how it turns back into curl text or goes on the wire.
import { CurlParseError } from './tokenize'

export interface Param {
  readonly name: string
  readonly value: string
  readonly enabled: boolean
  /** The segment exactly as written (still URL-encoded); dropped as soon as the user edits it. */
  readonly raw?: string
}

export type BodyType = 'none' | 'text' | 'urlencoded' | 'form'

export interface CurlRequest {
  readonly method: string
  /** Without query string and fragment. */
  readonly url: string
  readonly query: readonly Param[]
  readonly headers: readonly Param[]
  readonly bodyType: BodyType
  /** Used when bodyType is 'text'. */
  readonly body: string
  /** Used when bodyType is 'urlencoded' or 'form'. */
  readonly fields: readonly Param[]
  readonly followRedirects: boolean
  readonly insecure: boolean
  readonly timeoutSec: number | null
}

export interface WireRequest {
  readonly method: string
  readonly url: string
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly body: string | null
  readonly followRedirects: boolean
  readonly insecure: boolean
  readonly timeoutMs: number
}

export const DEFAULT_TIMEOUT_MS = 30_000
/** Keep in step with electron/http.cjs. */
const MAX_TIMEOUT_MS = 600_000
export const FORM_TYPE = 'application/x-www-form-urlencoded'

export const EMPTY_REQUEST: CurlRequest = {
  method: 'GET',
  url: '',
  query: [],
  headers: [],
  bodyType: 'none',
  body: '',
  fields: [],
  followRedirects: false,
  insecure: false,
  timeoutSec: null,
}

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '))
  } catch {
    // A stray `%` is not an escape: show the text as it was written.
    return text
  }
}

/** `a=1&b=2` → params that remember their original spelling. */
export function parsePairs(text: string): Param[] {
  return text
    .split('&')
    .filter((raw) => raw !== '')
    .map((raw) => {
      const eq = raw.indexOf('=')
      const name = eq < 0 ? raw : raw.slice(0, eq)
      return { name: decode(name), value: eq < 0 ? '' : decode(raw.slice(eq + 1)), enabled: true, raw }
    })
}

const active = (params: readonly Param[]): readonly Param[] => params.filter((p) => p.enabled && p.name + p.value !== '')

const joinPairs = (params: readonly Param[]): string =>
  active(params)
    .map((p) => p.raw ?? `${encodeURIComponent(p.name)}=${encodeURIComponent(p.value)}`)
    .join('&')

export function fullUrl(request: CurlRequest): string {
  const query = joinPairs(request.query)
  return query ? `${request.url}?${query}` : request.url
}

/** Split a typed or pasted address into the base URL and its query params. */
export function splitUrl(address: string): { url: string; query: Param[] } {
  const [withoutHash] = address.trim().split('#')
  const mark = withoutHash.indexOf('?')
  const base = mark < 0 ? withoutHash : withoutHash.slice(0, mark)
  // curl assumes http:// when the scheme is missing.
  const url = base === '' || /^[a-z][a-z0-9+.-]*:\/\//i.test(base) ? base : `http://${base}`
  return { url, query: mark < 0 ? [] : parsePairs(withoutHash.slice(mark + 1)) }
}

const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

const hasBody = (request: CurlRequest): boolean =>
  request.bodyType === 'text' ? request.body !== '' : request.bodyType !== 'none' && active(request.fields).length > 0

function methodArgs(request: CurlRequest): string[] {
  if (request.method === 'HEAD') return ['-I']
  const implied = hasBody(request) ? 'POST' : 'GET'
  if (request.method === implied) return []
  // `-X` accepts any word: quote one a shell could read as something else.
  return [`-X ${/^[A-Z0-9-]+$/.test(request.method) ? request.method : quote(request.method)}`]
}

function bodyArgs(request: CurlRequest): string[] {
  if (!hasBody(request)) return []
  if (request.bodyType === 'text') return [`--data-raw ${quote(request.body)}`]
  if (request.bodyType === 'urlencoded') return [`--data-raw ${quote(joinPairs(request.fields))}`]
  return active(request.fields).map((p) => `--form-string ${quote(`${p.name}=${p.value}`)}`)
}

export function toCurl(request: CurlRequest): string {
  const head = ['curl', ...methodArgs(request), quote(fullUrl(request))].join(' ')
  const rest = [
    // `Name;` is curl's spelling for a header with an empty value.
    ...active(request.headers).map((h) => `-H ${quote(h.value === '' ? `${h.name};` : `${h.name}: ${h.value}`)}`),
    ...bodyArgs(request),
    ...(request.followRedirects ? ['-L'] : []),
    ...(request.insecure ? ['-k'] : []),
    ...(request.timeoutSec === null ? [] : [`-m ${request.timeoutSec}`]),
  ]
  return [head, ...rest].join(' \\\n  ')
}

type Headers = ReadonlyArray<readonly [string, string]>

const isContentType = ([name]: readonly [string, string]): boolean => name.toLowerCase() === 'content-type'

const escapeFieldName = (name: string): string => name.replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/"/g, '%22')

function multipart(fields: readonly Param[]): { type: string; body: string } {
  const boundary = `----QAReadar${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`
  const parts = active(fields).map(
    (p) => `--${boundary}\r\nContent-Disposition: form-data; name="${escapeFieldName(p.name)}"\r\n\r\n${p.value}\r\n`,
  )
  return { type: `multipart/form-data; boundary=${boundary}`, body: `${parts.join('')}--${boundary}--\r\n` }
}

function wireBody(request: CurlRequest, headers: Headers): { headers: Headers; body: string | null } {
  if (!hasBody(request)) return { headers, body: null }
  if (request.bodyType !== 'form') {
    // What curl itself sends for --data-raw when no type is given.
    const typed: Headers = headers.some(isContentType) ? headers : [...headers, ['Content-Type', FORM_TYPE]]
    return { headers: typed, body: request.bodyType === 'text' ? request.body : joinPairs(request.fields) }
  }
  // The boundary is ours, so a hand-written Content-Type would break the body.
  const { type, body } = multipart(request.fields)
  return { headers: [...headers.filter((h) => !isContentType(h)), ['Content-Type', type]], body }
}

function checkedUrl(address: string): string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    throw new CurlParseError('badUrl', address)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new CurlParseError('badUrl', address)
  return url.href
}

export function toWire(request: CurlRequest): WireRequest {
  const headers: Headers = active(request.headers).map((h) => [h.name.trim(), h.value] as const)
  return {
    method: request.method,
    url: checkedUrl(fullUrl(request)),
    ...wireBody(request, headers),
    followRedirects: request.followRedirects,
    insecure: request.insecure,
    timeoutMs: request.timeoutSec ? Math.min(Math.ceil(request.timeoutSec * 1000), MAX_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS,
  }
}
