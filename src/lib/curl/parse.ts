// `curl …` command line → CurlRequest. Only what makes sense to replay from the app.
import { EMPTY_REQUEST, FORM_TYPE, parsePairs, splitUrl, type CurlRequest, type Param } from './request'
import { CurlParseError, tokenize } from './tokenize'

export { CurlParseError }

export interface CurlWarning {
  /** ignored: understood but not supported; unknown: not recognised; file: needs a local file. */
  readonly code: 'ignored' | 'unknown' | 'file'
  readonly detail: string
}

export interface ParsedCurl {
  readonly request: CurlRequest
  readonly warnings: readonly CurlWarning[]
}

/** Everything collected from the arguments before it is turned into a request. */
interface Draft {
  url: string
  method: string
  headers: Param[]
  data: string[]
  fields: Param[]
  get: boolean
  head: boolean
  json: boolean
  followRedirects: boolean
  insecure: boolean
  timeoutSec: number | null
  warnings: CurlWarning[]
}

const warn = (draft: Draft, code: CurlWarning['code'], detail: string): void => {
  draft.warnings.push({ code, detail })
}

const addHeader = (draft: Draft, name: string, value: string): void => {
  draft.headers.push({ name, value, enabled: true })
}

function headerLine(draft: Draft, line: string): void {
  if (line.startsWith('@')) return warn(draft, 'file', line)
  const colon = line.indexOf(':')
  if (colon > 0) {
    const value = line.slice(colon + 1).trim()
    // `Name:` with nothing after it tells curl to remove the header.
    if (value !== '') addHeader(draft, line.slice(0, colon).trim(), value)
  } else if (line.endsWith(';')) addHeader(draft, line.slice(0, -1), '')
}

function data(draft: Draft, value: string): void {
  if (value.startsWith('@')) warn(draft, 'file', value)
  else draft.data.push(value)
}

function dataUrlEncode(draft: Draft, value: string): void {
  const match = /^([^=@]*)([=@])([\s\S]*)$/.exec(value)
  if (match?.[2] === '@') return warn(draft, 'file', value)
  const [name, content] = match ? [match[1], match[3]] : ['', value]
  draft.data.push(name ? `${name}=${encodeURIComponent(content)}` : encodeURIComponent(content))
}

function formField(draft: Draft, value: string, literal: boolean): void {
  const eq = value.indexOf('=')
  let content = value.slice(eq + 1)
  if (eq < 0 || (!literal && /^[@<]/.test(content))) return warn(draft, 'file', value)
  // `;type=…` and friends describe the part; they are not part of its value.
  const modifier = literal ? null : /;\s*(?:type|filename|headers|encoder)=[\s\S]*$/.exec(content)
  if (modifier) {
    warn(draft, 'ignored', modifier[0])
    content = content.slice(0, modifier.index)
  }
  draft.fields.push({ name: value.slice(0, eq), value: content, enabled: true })
}

function basicAuth(draft: Draft, credentials: string): void {
  const bytes = new TextEncoder().encode(credentials.includes(':') ? credentials : `${credentials}:`)
  addHeader(draft, 'Authorization', `Basic ${btoa(String.fromCharCode(...bytes))}`)
}

const cookie = (draft: Draft, value: string): void => {
  if (value.includes('=')) addHeader(draft, 'Cookie', value)
  else warn(draft, 'file', value)
}

const maxTime = (draft: Draft, value: string): void => {
  draft.timeoutSec = Number(value) > 0 ? Number(value) : null
}

type Apply = (draft: Draft, value: string) => void

const method: Apply = (d, v) => void (d.method = v.toUpperCase())
const userAgent: Apply = (d, v) => addHeader(d, 'User-Agent', v)
const referer: Apply = (d, v) => addHeader(d, 'Referer', v)

/** Options that take a value. */
const VALUE_OPTIONS = new Map<string, Apply>([
  ['-X', method],
  ['--request', method],
  ['-H', headerLine],
  ['--header', headerLine],
  ['-d', data],
  ['--data', data],
  ['--data-ascii', data],
  ['--data-binary', data],
  ['--data-raw', (d, v) => void d.data.push(v)],
  ['--data-urlencode', dataUrlEncode],
  ['--json', (d, v) => {
    d.json = true
    data(d, v)
  }],
  ['-F', (d, v) => formField(d, v, false)],
  ['--form', (d, v) => formField(d, v, false)],
  ['--form-string', (d, v) => formField(d, v, true)],
  ['-u', basicAuth],
  ['--user', basicAuth],
  ['-A', userAgent],
  ['--user-agent', userAgent],
  ['-e', referer],
  ['--referer', referer],
  ['-b', cookie],
  ['--cookie', cookie],
  ['-m', maxTime],
  ['--max-time', maxTime],
  ['--url', (d, v) => void (d.url = v)],
])

type Switch = 'get' | 'head' | 'followRedirects' | 'insecure'

const FLAGS = new Map<string, Switch>([
  ['-G', 'get'], ['--get', 'get'],
  ['-I', 'head'], ['--head', 'head'],
  ['-L', 'followRedirects'], ['--location', 'followRedirects'],
  ['-k', 'insecure'], ['--insecure', 'insecure'],
])

/** Only change what curl prints, so there is nothing to warn about. */
const SILENT = new Set(['-s', '--silent', '-S', '--show-error', '-v', '--verbose', '-i', '--include', '--compressed', '-g', '--globoff', '-#', '--progress-bar', '-f', '--fail'])

/** Not supported, but their value must not be mistaken for the URL. */
const IGNORED_WITH_VALUE = new Set(['-o', '--output', '-x', '--proxy', '-w', '--write-out', '-c', '--cookie-jar', '--connect-timeout', '--retry', '-T', '--upload-file', '-E', '--cert', '--key', '--cacert', '-D', '--dump-header', '-K', '--config', '-r', '--range', '--resolve', '--max-redirs', '--retry-delay', '--retry-max-time', '--oauth2-bearer', '--capath', '--interface', '--connect-to', '--limit-rate', '--noproxy', '--unix-socket', '--cert-type', '--key-type', '--pass', '--proxy-user', '-U', '--stderr', '--trace', '--trace-ascii'])

/** `-sSL` → -s -S -L; `-XPOST` → -X POST. */
function expand(word: string): string[] {
  if (!/^-[^-]./.test(word)) return [word]
  const out: string[] = []
  for (let i = 1; i < word.length; i++) {
    const option = `-${word[i]}`
    out.push(option)
    if (VALUE_OPTIONS.has(option) || IGNORED_WITH_VALUE.has(option)) {
      const attached = word.slice(i + 1)
      return attached ? [...out, attached] : out
    }
  }
  return out
}

const emptyDraft = (): Draft => ({ url: '', method: '', headers: [], data: [], fields: [], get: false, head: false, json: false, followRedirects: false, insecure: false, timeoutSec: null, warnings: [] })

function readArguments(words: readonly string[]): Draft {
  const draft = emptyDraft()
  let i = 0
  const take = (option: string): string => {
    if (i >= words.length) throw new CurlParseError('noValue', option)
    return words[i++]
  }
  while (i < words.length) {
    const word = words[i++]
    if (!word.startsWith('-') || word === '-') {
      if (draft.url) warn(draft, 'ignored', word)
      else draft.url = word
      continue
    }
    const parts = expand(word)
    for (let j = 0; j < parts.length; j++) {
      const option = parts[j]
      const apply = VALUE_OPTIONS.get(option)
      const flag = FLAGS.get(option)
      // A value written against the option (`-XPOST`) is the next part, else the next word.
      const value = (): string => (j + 1 < parts.length ? parts[++j] : take(option))
      if (apply) apply(draft, value())
      else if (flag) draft[flag] = true
      else if (IGNORED_WITH_VALUE.has(option)) {
        value()
        warn(draft, 'ignored', option)
      } else if (!SILENT.has(option)) warn(draft, 'unknown', option)
    }
  }
  return draft
}

const findHeader = (headers: readonly Param[], name: string): Param | undefined =>
  headers.find((h) => h.name.toLowerCase() === name)

/** curl's implicit headers, made visible so they can be edited. */
function withImpliedHeaders(draft: Draft, bodyType: CurlRequest['bodyType']): Param[] {
  const implied: ReadonlyArray<readonly [string, string]> = draft.json
    ? [['Content-Type', 'application/json'], ['Accept', 'application/json']]
    : bodyType === 'text'
      ? [['Content-Type', FORM_TYPE]]
      : []
  const missing = implied.filter(([name]) => !findHeader(draft.headers, name.toLowerCase()))
  return [...draft.headers, ...missing.map(([name, value]) => ({ name, value, enabled: true }))]
}

function bodyOf(draft: Draft): Pick<CurlRequest, 'bodyType' | 'body' | 'fields'> {
  if (draft.fields.length > 0) return { bodyType: 'form', body: '', fields: draft.fields }
  if (draft.get || draft.data.length === 0) return { bodyType: 'none', body: '', fields: [] }
  const body = draft.data.join(draft.json ? '' : '&')
  const type = findHeader(draft.headers, 'content-type')?.value.toLowerCase()
  const encoded = !draft.json && (type === undefined || type.startsWith(FORM_TYPE))
  const looksPairs = body.split('&').every((part) => /^[^={}[\]<>"\s]+=[^\n]*$/.test(part))
  return encoded && looksPairs
    ? { bodyType: 'urlencoded', body: '', fields: parsePairs(body) }
    : { bodyType: 'text', body, fields: [] }
}

function methodOf(draft: Draft, bodyType: CurlRequest['bodyType']): string {
  if (draft.method) return draft.method
  if (draft.head) return 'HEAD'
  return bodyType === 'none' ? 'GET' : 'POST'
}

export function parseCurl(text: string): ParsedCurl {
  const words = tokenize(text.replace(/^\s*[$>]\s+/, ''))
  if (!/^(?:.*[/\\])?curl(?:\.exe)?$/i.test(words[0] ?? '')) throw new CurlParseError('notCurl')
  const draft = readArguments(words.slice(1))
  if (!draft.url) throw new CurlParseError('noUrl')

  const { url, query } = splitUrl(draft.url)
  const body = bodyOf(draft)
  const extraQuery = draft.get ? parsePairs(draft.data.join('&')) : []
  return {
    request: {
      ...EMPTY_REQUEST,
      ...body,
      method: methodOf(draft, body.bodyType),
      url,
      query: [...query, ...extraQuery],
      headers: withImpliedHeaders(draft, body.bodyType),
      followRedirects: draft.followRedirects,
      insecure: draft.insecure,
      timeoutSec: draft.timeoutSec,
    },
    warnings: draft.warnings,
  }
}
