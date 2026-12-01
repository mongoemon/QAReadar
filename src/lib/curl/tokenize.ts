// Split a shell command line into words, the way bash would (no variables or globbing).

export type CurlErrorCode = 'notCurl' | 'noUrl' | 'noValue' | 'quote' | 'badUrl'

export class CurlParseError extends Error {
  readonly code: CurlErrorCode
  readonly detail: string

  constructor(code: CurlErrorCode, detail = '') {
    super(`${code} ${detail}`.trim())
    this.name = 'CurlParseError'
    this.code = code
    this.detail = detail
  }
}

const ANSI_ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', '\\': '\\', "'": "'", '"': '"' }

interface Piece {
  readonly text: string
  /** Index just after the piece. */
  readonly end: number
}

function singleQuoted(source: string, start: number): Piece {
  const end = source.indexOf("'", start)
  if (end < 0) throw new CurlParseError('quote')
  return { text: source.slice(start, end), end: end + 1 }
}

function doubleQuoted(source: string, start: number): Piece {
  let text = ''
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (char === '"') return { text, end: i + 1 }
    const next = source[i + 1]
    if (char === '\\' && (next === '"' || next === '\\' || next === '$' || next === '`' || next === '\n')) {
      if (next !== '\n') text += next
      i++
    } else text += char
  }
  throw new CurlParseError('quote')
}

/** `$'…'`, which DevTools emits for bodies with newlines or quotes. */
function ansiQuoted(source: string, start: number): Piece {
  let text = ''
  for (let i = start; i < source.length; i++) {
    const char = source[i]
    if (char === "'") return { text, end: i + 1 }
    if (char !== '\\') {
      text += char
      continue
    }
    const unicode = /^(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2}))/.exec(source.slice(i + 1, i + 6))
    if (unicode) {
      text += String.fromCharCode(parseInt(unicode[1] ?? unicode[2], 16))
      i += unicode[0].length
    } else {
      const next = source[++i] ?? ''
      text += ANSI_ESCAPES[next] ?? `\\${next}`
    }
  }
  throw new CurlParseError('quote')
}

/** "Copy as cURL (cmd)" escapes with carets; strip them and the rest reads like bash. */
const fromCmd = (source: string): string =>
  // Only when a caret form appears before any plain quote: bash text may hold carets inside quotes.
  /^[^'"]*(?:\^"|\s\^\r?\n)/.test(source) ? source.replace(/\^\r?\n/g, ' ').replace(/\^([\s\S])/g, '$1') : source

export function tokenize(input: string): string[] {
  const source = fromCmd(input).replace(/\r\n/g, '\n')
  const words: string[] = []
  let word: string | null = null
  const add = (text: string): void => {
    word = (word ?? '') + text
  }
  const finish = (): void => {
    if (word !== null) words.push(word)
    word = null
  }
  for (let i = 0; i < source.length; ) {
    const char = source[i]
    if (/\s/.test(char)) {
      finish()
      i++
      continue
    }
    if (char === '\\') {
      // A backslash before a newline only joins the lines; it does not start a word.
      if (source[i + 1] !== '\n') add(source[i + 1] ?? '')
      i += 2
      continue
    }
    let piece: Piece
    if (char === "'") piece = singleQuoted(source, i + 1)
    else if (char === '"') piece = doubleQuoted(source, i + 1)
    else if (char === '$' && source[i + 1] === "'") piece = ansiQuoted(source, i + 2)
    else piece = { text: char, end: i + 1 }
    add(piece.text)
    i = piece.end
  }
  finish()
  return words
}
