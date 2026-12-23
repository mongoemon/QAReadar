import { PLATFORM, formatCombo } from '../lib/shortcuts'
import {
  EXTENDED_ESCAPES,
  findMatches,
  replaceAll,
  replacementFor,
  replaceMatch,
  type FindOptions,
  type Match,
} from '../lib/findReplace'
import { localized, t } from '../lib/i18n'
import { el } from './dom'
import { iconButton } from './icons'

export interface FindHost {
  getText(): string
  setText(text: string): void
  /** True when exact match offsets can be selected (markdown source mode). */
  canSelect(): boolean
  select(start: number, end: number): void
  /** Fallback for rendered view: highlight the next hit in the page. */
  findInView(query: string, options: FindOptions, backwards: boolean): boolean
  /** Called when the bar closes, e.g. to clear highlights left in the view. */
  onClose?(): void
}

export interface FindBar {
  readonly element: HTMLElement
  /** `seed`: text to search for (e.g. the editor's single-line selection). */
  open(withReplace: boolean, seed?: string): void
  close(): void
}

function checkbox(label: string): { box: HTMLInputElement; node: HTMLElement } {
  const box = el('input', { type: 'checkbox' })
  return { box, node: el('label', { class: 'find-opt' }, box, label) }
}

export function createFindBar(host: FindHost, signal?: AbortSignal): FindBar {
  const findInput = el('input', { class: 'find-input', type: 'search' })
  const replaceInput = el('input', { class: 'find-input', type: 'text' })
  const status = el('span', { class: 'find-status', role: 'status' })
  const prev = iconButton('chevronUp', () => t('find.prev'), { signal, variant: 'small ghost', shortcut: formatCombo('Shift+Enter', PLATFORM) })
  const next = iconButton('chevronDown', () => t('find.next'), { signal, variant: 'small ghost', shortcut: formatCombo('Enter', PLATFORM) })
  const replaceOne = iconButton('replace', () => t('find.replaceOneTip'), { signal, variant: 'small', text: () => t('find.replaceOne') })
  const replaceEvery = iconButton('replaceAll', () => t('find.replaceAllTip'), { signal, variant: 'small', text: () => t('find.replaceAll') })
  const closeBtn = iconButton('close', () => t('find.close'), { signal, variant: 'small ghost', shortcut: 'Esc' })
  const caseOpt = checkbox('Aa')
  const wordOpt = checkbox('W')
  const extOpt = checkbox('\\n')
  const regexOpt = checkbox('.*')
  const dotOpt = checkbox('.⏎')
  dotOpt.node.hidden = true
  localized(() => {
    findInput.setAttribute('aria-label', t('find.aria'))
    findInput.placeholder = t('find.placeholder')
    replaceInput.setAttribute('aria-label', t('find.replaceAria'))
    replaceInput.placeholder = t('find.replacePlaceholder')
    caseOpt.box.title = t('find.case')
    regexOpt.box.title = t('find.regex')
    wordOpt.box.title = t('find.word')
    extOpt.box.title = t('find.extended', { escapes: EXTENDED_ESCAPES })
    dotOpt.box.title = t('find.dotAll')
    for (const opt of [caseOpt, wordOpt, extOpt, regexOpt, dotOpt]) opt.node.title = opt.box.title
  }, signal)

  const replaceRow = el('div', { class: 'find-row' }, replaceInput, replaceOne, replaceEvery)
  const element = el(
    'div',
    { class: 'findbar', role: 'search' },
    el('div', { class: 'find-row' }, findInput, prev, next, caseOpt.node, wordOpt.node, extOpt.node, regexOpt.node, dotOpt.node, status, closeBtn),
    replaceRow,
  )
  element.hidden = true

  let current = -1

  const options = (): FindOptions => ({
    caseSensitive: caseOpt.box.checked,
    regex: regexOpt.box.checked,
    extended: extOpt.box.checked,
    wholeWord: wordOpt.box.checked,
    dotAll: dotOpt.box.checked,
  })

  // Normal / Extended / Regex are one choice in Notepad++: ticking one clears the other.
  const resetSearch = (): void => {
    current = -1
    status.textContent = ''
  }
  extOpt.box.addEventListener('change', () => {
    if (extOpt.box.checked) regexOpt.box.checked = false
    dotOpt.node.hidden = !regexOpt.box.checked
    resetSearch()
  })
  regexOpt.box.addEventListener('change', () => {
    if (regexOpt.box.checked) extOpt.box.checked = false
    dotOpt.node.hidden = !regexOpt.box.checked
    resetSearch()
  })
  for (const opt of [caseOpt, wordOpt, dotOpt]) opt.box.addEventListener('change', resetSearch)

  function matches(): readonly Match[] | null {
    const result = findMatches(host.getText(), findInput.value, options())
    if (!result.ok) {
      status.textContent = result.error
      return null
    }
    return result.matches
  }

  function step(direction: 1 | -1): void {
    if (findInput.value === '') {
      status.textContent = ''
      return
    }
    if (!host.canSelect()) {
      const found = host.findInView(findInput.value, options(), direction === -1)
      status.textContent = found ? '' : t('find.none')
      return
    }
    const list = matches()
    if (list === null) return
    if (list.length === 0) {
      current = -1
      status.textContent = t('find.none')
      return
    }
    current = (current + direction + list.length) % list.length
    host.select(list[current].start, list[current].end)
    status.textContent = `${current + 1} / ${list.length}`
  }

  function doReplaceOne(): void {
    if (!host.canSelect()) {
      status.textContent = t('find.sourceOnly')
      return
    }
    const list = matches()
    if (list === null || list.length === 0) return
    const index = current >= 0 && current < list.length ? current : 0
    const text = host.getText()
    const hit = list[index]
    const replacement = replacementFor(text, hit, findInput.value, replaceInput.value, options())
    host.setText(replaceMatch(text, hit, replacement))
    current = index - 1
    step(1)
  }

  function doReplaceAll(): void {
    const result = replaceAll(host.getText(), findInput.value, replaceInput.value, options())
    if (result.count > 0) host.setText(result.text)
    status.textContent = result.count > 0 ? t('find.replaced', { n: result.count }) : t('find.none')
    current = -1
  }

  findInput.addEventListener('input', () => {
    current = -1
    status.textContent = ''
  })
  findInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault()
      step(ev.shiftKey ? -1 : 1)
    }
  })
  replaceInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault()
      if (ev.ctrlKey || ev.metaKey) doReplaceAll()
      else doReplaceOne()
    }
  })
  element.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation()
      close()
    }
  })
  prev.addEventListener('click', () => step(-1))
  next.addEventListener('click', () => step(1))
  replaceOne.addEventListener('click', doReplaceOne)
  replaceEvery.addEventListener('click', doReplaceAll)
  closeBtn.addEventListener('click', () => close())

  function open(withReplace: boolean, seed?: string): void {
    if (seed && !seed.includes('\n')) {
      findInput.value = seed
      resetSearch()
    }
    element.hidden = false
    replaceRow.hidden = !withReplace
    findInput.focus()
    findInput.select()
  }

  function close(): void {
    element.hidden = true
    status.textContent = ''
    current = -1
    host.onClose?.()
  }

  return { element, open, close }
}
