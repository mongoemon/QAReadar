import { findInDocs, type DocGroup, type DocSearchResult, type SearchDoc } from '../lib/docSearch'
import { findMatches, type FindOptions, type Match } from '../lib/findReplace'
import { localized, t } from '../lib/i18n'
import { el } from './dom'
import { iconButton } from './icons'

/** What the panel needs from the tab (or split) whose open documents it searches. */
export interface DocSearchHost {
  /** Every open document with its live text — exactly the text offsets will be applied to. */
  docs(): readonly SearchDoc[]
  /** Bring a document forward; returns the text the editor now holds for it. */
  show(docId: string): string
  /** Select a range in the document that is now shown and scroll it into view. */
  select(start: number, end: number): void
  /** Called when the panel is closed, e.g. to hand focus back to the editor. */
  onClose?(): void
}

export interface DocSearchPanel {
  readonly element: HTMLElement
  /** Show the panel and focus the search box; `seed` (a single line) replaces its text. */
  open(seed?: string): void
  close(): void
  toggle(): void
  isOpen(): boolean
}

const SEARCH_DELAY_MS = 200

interface Search {
  readonly query: string
  readonly options: FindOptions
}

function checkbox(label: string): { box: HTMLInputElement; node: HTMLElement } {
  const box = el('input', { type: 'checkbox' })
  return { box, node: el('label', { class: 'find-opt' }, box, label) }
}

export function createDocSearchPanel(host: DocSearchHost, signal?: AbortSignal): DocSearchPanel {
  const title = el('span', { class: 'dsr-title' })
  const closeBtn = iconButton('close', () => t('dsr.close'), { signal, variant: 'small ghost', shortcut: 'Esc' })
  const input = el('input', { class: 'find-input dsr-input', type: 'search', spellcheck: 'false', autocomplete: 'off' })
  const caseOpt = checkbox('Aa')
  const wordOpt = checkbox('W')
  const regexOpt = checkbox('.*')
  const status = el('div', { class: 'dsr-status', role: 'status' })
  const list = el('div', { class: 'dsr-list' })
  const element = el(
    'aside',
    { class: 'dsr', role: 'search' },
    el('div', { class: 'dsr-head' }, title, closeBtn),
    input,
    el('div', { class: 'dsr-opts' }, caseOpt.node, wordOpt.node, regexOpt.node),
    status,
    list,
  )
  element.hidden = true

  let timer: number | undefined
  let search: Search = { query: '', options: { caseSensitive: false, regex: false } }
  let result: DocSearchResult | null = null
  /** The text each document had when the results were made, to notice edits since. */
  let snapshot = new Map<string, string>()
  let current: HTMLElement | null = null

  const options = (): FindOptions => ({
    caseSensitive: caseOpt.box.checked,
    regex: regexOpt.box.checked,
    wholeWord: wordOpt.box.checked,
  })

  function summary(found: Extract<DocSearchResult, { ok: true }>): string {
    if (search.query === '') return ''
    if (found.total === 0) return t('dsr.none')
    const text = t('dsr.summary', { n: found.total, docs: found.groups.length })
    return found.truncated ? `${text} · ${t('dsr.truncated')}` : text
  }

  function hitButton(group: DocGroup, index: number): HTMLButtonElement {
    const hit = group.hits[index]
    const button = el(
      'button',
      { class: 'dsr-hit', type: 'button', title: `${group.name}:${hit.line}:${hit.col}` },
      el('span', { class: 'dsr-line' }, String(hit.line)),
      el('span', { class: 'dsr-snippet' }, hit.before, el('mark', {}, hit.match), hit.after),
    )
    button.addEventListener('click', () => reveal(group, index, button))
    return button
  }

  function groupNode(group: DocGroup): HTMLElement {
    const hits = el('div', { class: 'dsr-hits' }, ...group.hits.map((_, index) => hitButton(group, index)))
    const head = el(
      'button',
      { class: 'dsr-group', type: 'button', 'aria-expanded': 'true' },
      el('span', { class: 'dsr-name' }, group.name),
      el('span', { class: 'dsr-count' }, String(group.total)),
    )
    head.addEventListener('click', () => {
      const expand = hits.hidden
      hits.hidden = !expand
      head.setAttribute('aria-expanded', String(expand))
    })
    return el('section', { class: 'dsr-doc' }, head, hits)
  }

  function render(): void {
    current = null
    if (result === null) {
      status.textContent = ''
      list.replaceChildren()
      return
    }
    if (!result.ok) {
      status.textContent = result.error
      list.replaceChildren()
      return
    }
    status.textContent = summary(result)
    list.replaceChildren(...result.groups.map(groupNode))
  }

  function run(): void {
    window.clearTimeout(timer)
    const docs = host.docs()
    snapshot = new Map(docs.map((doc) => [doc.id, doc.text]))
    search = { query: input.value, options: options() }
    result = findInDocs(docs, search.query, search.options)
    render()
  }

  function reveal(group: DocGroup, index: number, button: HTMLElement): void {
    const text = host.show(group.docId)
    const edited = text !== snapshot.get(group.docId)
    let range: Match | null = group.hits[index]
    if (edited) {
      // The document changed since the search (or the editor normalised it): find the same
      // occurrence again in what is there now, then refresh the whole list.
      const found = findMatches(text, search.query, search.options)
      range = found.ok ? (found.matches[index] ?? null) : null
    }
    if (range) host.select(range.start, range.end)
    if (edited) {
      run()
      return
    }
    current?.classList.remove('current')
    current = button
    button.classList.add('current')
  }

  function moveFocus(from: HTMLElement, step: 1 | -1): void {
    const hits = [...list.querySelectorAll<HTMLElement>('.dsr-hit')].filter((node) => !node.closest('[hidden]'))
    const index = hits.indexOf(from)
    const next = index === -1 ? (step === 1 ? hits[0] : undefined) : hits[index + step]
    if (next) next.focus()
    else if (step === -1) input.focus()
  }

  input.addEventListener('input', () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(run, SEARCH_DELAY_MS)
  })
  for (const opt of [caseOpt, wordOpt, regexOpt]) opt.box.addEventListener('change', run)
  element.addEventListener('keydown', (ev) => {
    const target = ev.target instanceof HTMLElement ? ev.target : null
    if (ev.key === 'Escape') {
      ev.stopPropagation()
      close()
    } else if (ev.key === 'Enter' && target === input) {
      ev.preventDefault()
      run()
    } else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && target && (target === input || target.classList.contains('dsr-hit'))) {
      ev.preventDefault()
      moveFocus(target, ev.key === 'ArrowDown' ? 1 : -1)
    }
  })
  closeBtn.addEventListener('click', () => close())

  function open(seed?: string): void {
    element.hidden = false
    if (seed && !seed.includes('\n')) input.value = seed
    input.focus()
    input.select()
    if (input.value !== '') run()
  }

  function close(): void {
    window.clearTimeout(timer)
    element.hidden = true
    host.onClose?.()
  }

  localized(() => {
    title.textContent = t('dsr.title')
    element.setAttribute('aria-label', t('dsr.title'))
    input.setAttribute('aria-label', t('dsr.aria'))
    input.placeholder = t('dsr.placeholder')
    caseOpt.node.title = caseOpt.box.title = t('find.case')
    wordOpt.node.title = wordOpt.box.title = t('find.word')
    regexOpt.node.title = regexOpt.box.title = t('find.regex')
    if (!element.hidden) render()
  }, signal)

  return {
    element,
    open,
    close,
    toggle: () => (element.hidden ? open() : close()),
    isOpen: () => !element.hidden,
  }
}
