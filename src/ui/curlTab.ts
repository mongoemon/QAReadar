import { captureTextSave } from './saveTarget'
// cURL tab: paste a command, edit its parts, send it, read the response. The command text and the
// fields stay in step both ways; the text is what Open / Save work with.
import type { Command } from '../lib/commands'
import { parseCurl, type CurlWarning } from '../lib/curl/parse'
import { EMPTY_REQUEST, toCurl, toWire, type CurlRequest } from '../lib/curl/request'
import { SendError, isDesktop, sendRequest, webLimits, type WebLimit } from '../lib/curl/send'
import { CurlParseError } from '../lib/curl/tokenize'
import type { FileHandleLike, FileKind, OpenedFile } from '../lib/fileAccess'
import { localized, t } from '../lib/i18n'
import { createRequestEditor } from './curl/requestEditor'
import { createResponseView } from './curl/responseView'
import { el } from './dom'
import type { TabController } from './types'

const PARSE_DELAY_MS = 300
const DEFAULT_NAME = 'request.curl'

const KIND: FileKind = { description: 'cURL', mime: 'text/plain', extensions: ['curl'] }

const parseMessage = (error: unknown): string => {
  if (!(error instanceof CurlParseError)) return error instanceof Error ? error.message : String(error)
  return t(`curl.err.${error.code}`, { detail: error.detail })
}

const sendMessage = (error: unknown): string => {
  if (!(error instanceof SendError)) return parseMessage(error)
  if (error.code !== 'network') return t(`curl.err.${error.code}`)
  return t(isDesktop() ? 'curl.err.network' : 'curl.err.cors', { detail: error.message })
}

const warningText = (warning: CurlWarning): string => t(`curl.warn.${warning.code}`, { detail: warning.detail })
const limitText = (limit: WebLimit): string => t(`curl.limit.${limit.code}`, { detail: limit.detail })

export function createCurlTab(): TabController {
  const listeners: Array<() => void> = []
  const notify = (): void => listeners.forEach((listener) => listener())

  let request: CurlRequest = EMPTY_REQUEST
  let warnings: readonly CurlWarning[] = []
  let limits: readonly WebLimit[] = []
  let parseError: unknown = null
  let name = DEFAULT_NAME
  let documentVersion = 0
  let handle: FileHandleLike | null = null
  let savedText = ''
  let parseTimer: number | undefined
  let running: AbortController | null = null

  const source = el('textarea', { class: 'json-input curl-source', spellcheck: 'false' })
  const hint = el('span', { class: 'hint' })
  const sendBtn = el('button', { class: 'btn primary curl-send', type: 'button' })
  const notes = el('ul', { class: 'curl-notes', role: 'status' })
  const editor = createRequestEditor((patch) => update(patch))
  const response = createResponseView()

  const left = el(
    'div',
    { class: 'json-col curl-left' },
    el('div', { class: 'pane-bar' }, hint, sendBtn),
    source,
    notes,
    editor.element,
  )
  const element = el('section', { class: 'pane json-pane curl-pane' }, left, response.element)

  function renderNotes(): void {
    const messages = parseError ? [parseMessage(parseError)] : [...warnings.map(warningText), ...limits.map(limitText)]
    notes.replaceChildren(...messages.map((message) => el('li', {}, message)))
    notes.setAttribute('data-kind', parseError ? 'error' : 'warn')
    // While the text cannot be read, editing a field would overwrite what is being typed.
    editor.element.disabled = parseError !== null
  }

  /** A field was edited: the command text follows. */
  function update(patch: Partial<CurlRequest>): CurlRequest {
    request = { ...request, ...patch }
    source.value = toCurl(request)
    // The text was just rewritten without whatever could not be read.
    warnings = []
    limits = []
    renderNotes()
    notify()
    return request
  }

  function readSource(): void {
    window.clearTimeout(parseTimer)
    parseTimer = undefined
    parseError = null
    warnings = []
    limits = []
    try {
      const parsed = source.value.trim() === '' ? { request: EMPTY_REQUEST, warnings: [] } : parseCurl(source.value)
      request = parsed.request
      warnings = parsed.warnings
      editor.show(request)
    } catch (error) {
      parseError = error
    }
    renderNotes()
  }

  function setRunning(next: AbortController | null): void {
    running = next
    sendBtn.textContent = t(running ? 'curl.cancel' : 'curl.send')
  }

  async function send(): Promise<void> {
    if (parseTimer !== undefined) readSource()
    if (running || parseError) return
    const controller = new AbortController()
    // A newer document may be opened while waiting: then this answer is no longer wanted.
    const current = (): boolean => running === controller
    setRunning(controller)
    try {
      const wire = toWire(request)
      limits = webLimits(wire)
      renderNotes()
      response.show({ kind: 'busy' })
      const result = await sendRequest(wire, controller.signal)
      if (current()) response.show({ kind: 'done', response: result })
    } catch (error) {
      if (current()) response.show({ kind: 'error', message: () => sendMessage(error) })
    } finally {
      if (current()) setRunning(null)
    }
  }

  const stop = (): void => running?.abort()

  source.addEventListener('input', () => {
    window.clearTimeout(parseTimer)
    parseTimer = window.setTimeout(readSource, PARSE_DELAY_MS)
    notify()
  })
  sendBtn.addEventListener('click', () => (running ? stop() : void send()))

  localized(() => {
    source.setAttribute('aria-label', t('curl.sourceAria'))
    source.placeholder = t('curl.placeholder')
    hint.textContent = t(isDesktop() ? 'curl.hintDesktop' : 'curl.hintWeb')
    setRunning(running)
    renderNotes()
  })
  editor.show(request)

  const commands = (): Command[] => [
    { id: 'curl.send', title: t('curl.cmd.send'), run: () => void send() },
    { id: 'curl.cancel', title: t('curl.cmd.cancel'), run: stop },
    { id: 'curl.copy', title: t('curl.cmd.copy'), run: () => void response.copy() },
  ]

  const snapshot = () => ({ name, text: source.value, handle })
  function markSaved(savedName: string, savedHandle: FileHandleLike | null, writtenText = source.value): void {
    name = savedName
    handle = savedHandle
    savedText = writtenText
    notify()
  }

  return {
    id: 'curl',
    get label() {
      return t('tab.curl')
    },
    kind: KIND,
    element,
    commands,
    open(file: OpenedFile): void {
      documentVersion++
      stop()
      setRunning(null)
      name = file.name
      handle = file.handle
      source.value = file.text
      savedText = file.text
      readSource()
      response.show({ kind: 'idle' })
      notify()
    },
    snapshot,
    markSaved,
    captureSave: () => captureTextSave(snapshot(), () => documentVersion, markSaved),
    isDirty: () => source.value !== savedText,
    onChange(listener: () => void): void {
      listeners.push(listener)
    },
  }
}
