// What came back: a status line, then the body or the headers.
import { decodeBody, type HttpResponse } from '../../lib/curl/send'
import { localized, t } from '../../lib/i18n'
import { copyText } from '../clipboard'
import { el } from '../dom'
import { iconButton } from '../icons'
import { toast } from '../toast'

/** Pretty-printing a huge document would freeze the page. */
const MAX_PRETTY_CHARS = 2_000_000

const prettify = (text: string): string => {
  if (text.length > MAX_PRETTY_CHARS || !/^\s*[[{]/.test(text)) return text
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    // Not JSON after all: show it as it came.
    return text
  }
}

const formatSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`

type View = 'body' | 'headers'

export type ResponseState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'error'; readonly message: () => string }
  | { readonly kind: 'done'; readonly response: HttpResponse }

function content(response: HttpResponse, view: View): string {
  if (view === 'headers') return response.headers.map(([name, value]) => `${name}: ${value}`).join('\n')
  const text = decodeBody(response)
  return text === null ? t('curl.binary', { size: formatSize(response.body.length) }) : prettify(text)
}

function summary(response: HttpResponse): string {
  // HTTP/2 replies carry no status text.
  const code = [response.status, response.statusText].filter(Boolean).join(' ')
  const line = `${code} · ${Math.round(response.durationMs)} ms · ${formatSize(response.body.length)}`
  return response.truncated ? `${line} · ${t('curl.truncated')}` : line
}

function statusText(state: ResponseState): string {
  if (state.kind === 'busy') return t('curl.sending')
  if (state.kind === 'error') return state.message()
  return state.kind === 'done' ? summary(state.response) : t('curl.noResponse')
}

function statusKind(state: ResponseState): string {
  if (state.kind === 'error') return 'error'
  if (state.kind !== 'done') return ''
  return state.response.status >= 400 ? 'error' : 'ok'
}

export function createResponseView() {
  let state: ResponseState = { kind: 'idle' }
  let view: View = 'body'

  const status = el('p', { class: 'json-status curl-status', role: 'status' })
  const bodyBtn = el('button', { class: 'btn ghost small', type: 'button' })
  const headersBtn = el('button', { class: 'btn ghost small', type: 'button' })
  const copyBtn = iconButton('copy', () => t('curl.copyResponse'), { variant: 'small ghost' })
  const output = el('pre', { class: 'curl-output', tabindex: '0' })
  const element = el('div', { class: 'json-col' }, status, el('div', { class: 'pane-bar' }, bodyBtn, headersBtn, copyBtn), output)

  function render(): void {
    status.textContent = statusText(state)
    status.setAttribute('data-kind', statusKind(state))
    output.textContent = state.kind === 'done' ? content(state.response, view) : ''
    copyBtn.disabled = state.kind !== 'done'
    bodyBtn.setAttribute('aria-pressed', String(view === 'body'))
    headersBtn.setAttribute('aria-pressed', String(view === 'headers'))
  }

  const show = (next: ResponseState): void => {
    state = next
    render()
  }

  async function copy(): Promise<void> {
    if (state.kind !== 'done') return
    const ok = await copyText(output.textContent ?? '')
    toast(ok ? t('curl.copied') : t('msg.clipboard'), !ok)
  }

  const choose = (next: View): void => {
    view = next
    render()
  }
  bodyBtn.addEventListener('click', () => choose('body'))
  headersBtn.addEventListener('click', () => choose('headers'))
  copyBtn.addEventListener('click', () => void copy())
  localized(() => {
    bodyBtn.textContent = t('curl.body')
    headersBtn.textContent = t('curl.headers')
    render()
  })

  return { element, show, copy }
}
