import Editor from '@toast-ui/editor'
import '@toast-ui/editor/dist/toastui-editor.css'
import '@toast-ui/editor/dist/theme/toastui-editor-dark.css'
import { sanitizeMarkdownHtml } from '../lib/sanitizeHtml'
import type { Command } from '../lib/commands'
import { localized, t } from '../lib/i18n'
import { iconButton, setIconButton, type IconName } from './icons'
import { showMenu } from './menu'
import {
  activeDoc,
  addDoc,
  moveDoc,
  closeDoc,
  copyName,
  insertDocAfter,
  isDocDirty,
  keepOnly,
  markDocSaved,
  otherDocs,
  replaceDoc,
  setActive,
  steppedId,
  updateText,
  type Doc,
  type DocSet,
} from '../lib/docSet'
import { buildHtmlDocument } from '../lib/exportHtml'
import { downloadText } from '../lib/fileAccess'
import type { FileHandleLike, FileKind, OpenedFile, SavedFile } from '../lib/fileAccess'
import { offsetToPos } from '../lib/findReplace'
import { extractHeadings } from '../lib/outline'
import {
  FONT_DEFAULT,
  SPLIT_DEFAULT,
  SPLIT_MAX,
  SPLIT_MIN,
  WIDTH_CH,
  clampSplit,
  cycleWidth,
  isWidthPref,
  stepFontSize,
  type WidthPref,
} from '../lib/readingPrefs'
import { readStored, writeStored } from '../lib/safeStorage'
import { keyHint, shortcutLabel, withShortcuts } from '../lib/shortcuts'
import { computeStats } from '../lib/textStats'
import { createDocTabStrip } from './docTabStrip'
import { el } from './dom'
import { plantUmlAllowed, setPlantUmlAllowed } from './diagram/consent'
import { hasDiagrams, inlineDiagrams } from './diagram/exportDiagrams'
import { diagramPlugin } from './diagram/plugin'
import { createDocSearchPanel } from './docSearchPanel'
import { createFindBar } from './findBar'
import { createViewFinder } from './viewFind'
import { watchBrokenImages } from './markdown/brokenImages'
import { imageMenuItems, type ImageFixDeps } from './markdown/imageFix'
import { createImageLoader, withoutReplacements } from './markdown/imageLoader'
import type { ImagePrefs } from '../lib/imagePrefs'
import { createOverrideStore } from '../lib/imageOverride'
import { createDiskSync } from './markdown/diskSync'
import { createMarkdownSession } from './markdown/session'
import { createVisualPane, type VisualPane } from './markdown/visualPane'
import { createVisualSync, type VisualSync } from './markdown/visualSync'
import { toast } from './toast'
import type { TabController } from './types'

const FONT_KEY = 'mdreadar:read-font'
const WIDTH_KEY = 'mdreadar:read-width'
const SPLIT_KEY = 'mdreadar:md-split'
const IMG_LOAD_KEY = 'mdreadar:img-load'
const IMG_BASE_KEY = 'mdreadar:img-base'
const SPLIT_KEY_STEP = 2
const SIDE_EFFECT_DELAY_MS = 400
const VISUAL_SYNC_DELAY_MS = 250
const DEFAULT_NAME = 'untitled.md'

const KIND: FileKind = {
  description: 'Markdown',
  mime: 'text/markdown',
  extensions: ['md', 'markdown', 'txt'],
}

const makeDoc = (
  name: string,
  text: string,
  handle: FileHandleLike | null,
  savedText: string = text,
): Doc => ({ id: [...crypto.getRandomValues(new Uint32Array(4))].join('-'), name, text, savedText, handle })

function printHtml(html: string): void {
  const frame = el('iframe', { 'aria-hidden': 'true', tabindex: '-1' })
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  frame.srcdoc = html
  frame.addEventListener('load', () => {
    const win = frame.contentWindow
    if (!win) return
    win.addEventListener('afterprint', () => frame.remove())
    win.focus()
    win.print()
  })
  document.body.append(frame)
  window.setTimeout(() => frame.remove(), 120_000)
}

async function copyHtml(html: string, plain: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        }),
      ])
    } else {
      await navigator.clipboard.writeText(html)
    }
    return true
  } catch {
    return false
  }
}

/** The absolute http(s) address a link points to, or null for anchors, mailto: and the like. */
function webUrl(href: string | null): string | null {
  if (!href) return null
  try {
    const url = new URL(href, window.location.href)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function createMarkdownTab(): TabController {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const listeners: Array<() => void> = []

  // State is declared before the editor so early change events never hit a TDZ.
  const session = createMarkdownSession({
    defaultName: DEFAULT_NAME,
    makeDoc,
    getSet: () => set,
    setSet(next) {
      set = next
    },
    stampOf: (id) => disk.stampOf(id),
    setStamp: (id, stamp) => disk.setStamp(id, stamp),
    restored() {
      loadActive()
      void disk.check()
    },
  })
  const disk = createDiskSync({
    getSet: () => set,
    setSet(next) {
      set = next
    },
    editorText: () => sourceText(),
    show: () => loadActive(),
    renderTabs: () => renderDocTabs(),
    persist: session.persist,
  })

  let set: DocSet = session.initialSet()
  let loading = false
  let clean = false
  let sideTimer: number | undefined
  // The editable visual pane beside the source; both stay null where Toast UI has no split layout.
  let visualPane: VisualPane | null = null
  let visualSync: VisualSync | null = null
  let fontSize = Number(readStored(FONT_KEY)) || FONT_DEFAULT
  const storedWidth = readStored(WIDTH_KEY)
  let width: WidthPref = isWidthPref(storedWidth) ? storedWidth : 'normal'
  let split = clampSplit(readStored(SPLIT_KEY))
  let imagePrefs: ImagePrefs = { load: readStored(IMG_LOAD_KEY) !== '0', base: readStored(IMG_BASE_KEY) ?? '' }

  // ── chrome ──
  const outlineBtn = iconButton('outline', () => t('md.outline'), { variant: 'ghost', attrs: { 'aria-pressed': 'false' } })
  const findBtn = iconButton('search', () => t('md.find'), { variant: 'ghost', shortcut: () => shortcutLabel('md.find') })
  const findAllBtn = iconButton('searchAll', () => t('dsr.title'), { variant: 'ghost', shortcut: () => shortcutLabel('md.findAll') })
  const cleanBtn = iconButton('book', '', { variant: 'ghost', text: ' ', attrs: { 'aria-pressed': 'false' } })
  const smallerBtn = iconButton('textSmaller', () => t('md.smaller'), { variant: 'ghost' })
  const largerBtn = iconButton('textLarger', () => t('md.larger'), { variant: 'ghost' })
  const widthBtn = iconButton('widthNormal', '', { variant: 'ghost' })
  const imagesBtn = iconButton('image', '', { variant: 'ghost', attrs: { 'aria-pressed': 'true' } })
  const imageBase = el('input', { class: 'md-image-base', type: 'text', spellcheck: 'false', autocomplete: 'off' })
  const WIDTH_ICONS: Record<WidthPref, IconName> = { narrow: 'widthNarrow', normal: 'widthNormal', wide: 'widthWide' }
  const hint = el('span', { class: 'hint' })
  const bar = el(
    'div',
    { class: 'pane-bar' },
    el('span', { class: 'btn-group' }, disk.refreshButton, disk.refreshAllButton),
    disk.warning,
    el('span', { class: 'btn-group' }, outlineBtn, findBtn, findAllBtn),
    cleanBtn,
    el('span', { class: 'btn-group' }, smallerBtn, largerBtn, widthBtn),
    el('span', { class: 'btn-group' }, imagesBtn, imageBase),
    hint,
  )
  const docStrip = createDocTabStrip({
    commands: { newDoc: 'md.new', duplicate: 'md.duplicate', close: 'md.close' },
    getSet: () => set,
    newDocument,
    switchTo,
    duplicate: duplicateById,
    close: closeById,
    closeOthers,
    move: moveById,
    decorate: (doc) =>
      disk.isMissing(doc.id)
        ? {
            mark: el('span', { class: 'disk-warn-dot', 'aria-label': t('md.docMissingDot') }),
            title: t('md.docMissingTip', { name: doc.name }),
          }
        : null,
  })
  const outlineList = el('nav', { class: 'outline-list' })
  const outline = el('aside', { class: 'md-outline' }, outlineList)
  outline.hidden = true
  const host = el('div', { class: 'md-host' })
  watchBrokenImages(host)
  // Find in all open documents. Offsets always refer to the Markdown source, so a document is
  // shown in the source view (leaving Read & edit) before a hit is selected.
  const docSearch = createDocSearchPanel({
    docs: () => set.docs.map((doc) => ({ id: doc.id, name: doc.name, text: doc.id === set.activeId ? sourceText() : doc.text })),
    show(id) {
      switchTo(id)
      if (!editor.isMarkdownMode()) setClean(false)
      return editor.getMarkdown()
    },
    select(start, end) {
      const text = editor.getMarkdown()
      editor.setSelection(offsetToPos(text, start), offsetToPos(text, end))
      editor.focus()
    },
    onClose: () => editor.focus(),
  })
  const body = el('div', { class: 'md-body' }, outline, host, docSearch.element)
  const status = el('footer', { class: 'md-status', role: 'status' })

  // Toast UI reports the caret while it is still being constructed, before `editor` exists.
  let editorReady = false
  const editor = new Editor({
    el: host,
    height: '100%',
    initialEditType: 'markdown',
    previewStyle: 'vertical',
    initialValue: activeDoc(set).text,
    usageStatistics: false,
    customHTMLSanitizer: sanitizeMarkdownHtml,
    plugins: [diagramPlugin],
    theme: dark ? 'dark' : 'light',
    events: { change: handleChange, caretChange: () => editorReady && refreshStatus() },
  })
  editorReady = true

  /** The main editor's own WYSIWYG surface (Read & edit), not the one in the split view's right half. */
  function mainRendered(): HTMLElement | null {
    const all = body.querySelectorAll<HTMLElement>('.toastui-editor-ww-container .ProseMirror')
    return Array.from(all).find((node) => !visualPane?.contains(node)) ?? null
  }

  const viewFinder = createViewFinder(mainRendered)
  const findBar = createFindBar({
    getText: () => editor.getMarkdown(),
    setText(text) {
      editor.setMarkdown(text, false)
      handleChange()
    },
    canSelect: () => editor.isMarkdownMode(),
    select(start, end) {
      const text = editor.getMarkdown()
      editor.setSelection(offsetToPos(text, start), offsetToPos(text, end))
    },
    findInView: (query, options, backwards) => viewFinder.find(query, options, backwards),
    onClose: () => viewFinder.clear(),
  })

  const imageOverrides = createOverrideStore()
  const replacementFor = (src: string): string | undefined => imageOverrides.get(set.activeId, src)
  const imageLoader = createImageLoader([host], imagePrefs, replacementFor)
  const imageFix: ImageFixDeps = {
    store: imageOverrides,
    activeDocId: () => set.activeId,
    // Hidden editor surfaces can still hold the previous document.
    images: () => Array.from(host.querySelectorAll<HTMLImageElement>('img')).filter((img) => img.getClientRects().length > 0),
    refresh: () => imageLoader.update(imagePrefs),
  }

  const element = el('section', { class: 'pane md-pane' }, bar, docStrip.element, findBar.element, body, status)

  // ── helpers ──
  const notify = (): void => listeners.forEach((listener) => listener())

  function applyPrefs(): void {
    element.style.setProperty('--read-size', `${fontSize}px`)
    element.style.setProperty('--read-width', WIDTH_CH[width])
    renderWidthBtn()
    writeStored(FONT_KEY, String(fontSize))
    writeStored(WIDTH_KEY, width)
  }

  function refreshOutline(): void {
    const headings = extractHeadings(editor.getMarkdown())
    if (headings.length === 0) {
      outlineList.replaceChildren(el('p', { class: 'hint' }, t('md.noHeadings')))
      return
    }
    outlineList.replaceChildren(
      ...headings.map((heading, index) => {
        const item = el('button', { class: `outline-item level-${heading.level}`, type: 'button' }, heading.text)
        item.addEventListener('click', () => jumpTo(heading.line, index))
        return item
      }),
    )
  }

  function jumpTo(line: number, index: number): void {
    if (editor.isMarkdownMode()) {
      editor.setSelection([line, 1], [line, 1])
      editor.focus()
      return
    }
    const rendered = mainRendered()?.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')
    rendered?.[index]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  function refreshStatus(): void {
    const stats = computeStats(editor.getMarkdown())
    const minutes = stats.minutes === 0 ? '' : t('md.minutes', { m: stats.minutes })
    const summary = t('md.stats', { words: stats.words, chars: stats.chars }) + minutes
    if (!editor.isMarkdownMode()) {
      status.textContent = summary
      return
    }
    const start = editor.getSelection()[0]
    const [line, col] = Array.isArray(start) ? start : [1, 1]
    status.textContent = `${t('te.pos', { line, col })} · ${summary}`
  }

  function renderDocTabs(): void {
    disk.render()
    docStrip.render()
  }

  function scheduleSideEffects(): void {
    window.clearTimeout(sideTimer)
    sideTimer = window.setTimeout(() => {
      refreshOutline()
      refreshStatus()
      session.persist()
      renderDocTabs()
    }, SIDE_EFFECT_DELAY_MS)
  }

  /** The live document text, with any edit still waiting in the visual pane applied first. */
  function sourceText(): string {
    visualSync?.flush()
    return editor.getMarkdown()
  }

  function completeSave(id: string, text: string, saved: SavedFile): void {
    if (!set.docs.some((doc) => doc.id === id)) return
    set = markDocSaved(set, id, saved.name, saved.handle, text)
    disk.saved(id)
    renderDocTabs()
    session.persist()
    void disk.restamp(id, saved.handle)
    notify()
  }

  function handleChange(): void {
    if (loading) return
    set = updateText(set, activeDoc(set).id, editor.getMarkdown())
    visualSync?.sourceChanged()
    scheduleSideEffects()
    notify()
  }

  function loadActive(): void {
    const doc = activeDoc(set)
    const wasClean = !isDocDirty(doc)
    loading = true
    editor.setMarkdown(doc.text, false)
    loading = false
    // The editor may normalise whitespace; keep a clean document clean.
    const normalised = editor.getMarkdown()
    set = replaceDoc(set, doc.id, {
      ...doc,
      text: normalised,
      savedText: wasClean ? normalised : doc.savedText,
    })
    visualSync?.reset()
    imageLoader.update(imagePrefs)
    renderDocTabs()
    refreshOutline()
    refreshStatus()
    session.persist()
    notify()
  }

  function switchTo(id: string): void {
    if (id === set.activeId) return
    visualSync?.flush()
    set = setActive(set, id)
    loadActive()
  }

  function moveById(id: string, toIndex: number): void {
    set = moveDoc(set, id, toIndex)
    docStrip.render()
  }

  function newDocument(): void {
    visualSync?.flush()
    set = addDoc(set, session.blankDoc())
    loadActive()
    editor.focus()
  }

  function duplicateById(id: string): void {
    const source = set.docs.find((d) => d.id === id)
    if (!source) return
    // Take the live editor text for the active doc (the debounced update may not have run yet).
    const text = id === set.activeId ? sourceText() : source.text
    // A copy is a new, unsaved document: no file link, so Save asks where to put it.
    const copy = makeDoc(copyName(source.name, set.docs.map((d) => d.name)), text, null, '')
    set = insertDocAfter(set, id, copy)
    loadActive()
    editor.focus()
  }

  function closeOthers(id: string): void {
    visualSync?.flush()
    const others = otherDocs(set, id)
    const dirty = others.filter(isDocDirty)
    if (dirty.length > 0 && !window.confirm(t('md.confirmCloseOthers', { n: dirty.length }))) return
    for (const doc of others) {
      disk.forget(doc.id)
      imageOverrides.forget(doc.id)
    }
    set = keepOnly(set, id)
    loadActive()
  }

  /** Move to the next (+1) or previous (-1) document tab, wrapping around. */
  function cycleDoc(step: number): void {
    switchTo(steppedId(set, step))
  }

  function closeById(id: string): void {
    visualSync?.flush()
    const doc = set.docs.find((d) => d.id === id)
    if (!doc) return
    if (isDocDirty(doc) && !window.confirm(t('md.confirmClose', { name: doc.name }))) return
    set = closeDoc(set, id, session.blankDoc)
    disk.forget(id)
    imageOverrides.forget(id)
    loadActive()
  }

  function setClean(on: boolean): void {
    if (on) visualSync?.flush()
    clean = on
    element.classList.toggle('md-clean', on)
    cleanBtn.setAttribute('aria-pressed', String(on))
    renderCleanBtn()
    loading = true
    editor.changeMode(on ? 'wysiwyg' : 'markdown', true)
    loading = false
    if (on) mainRendered()?.focus()
    // Edits made while the split view was hidden have not reached the visual pane yet.
    else visualSync?.reset()
  }

  function setOutlineVisible(visible: boolean): void {
    outline.hidden = !visible
    outlineBtn.setAttribute('aria-pressed', String(visible))
    if (visible) refreshOutline()
  }

  /** The rendered document, diagrams as pictures. Stays synchronous when there are none. */
  function withRenderedHtml(use: (html: string) => void): void {
    const html = withoutReplacements(editor.getHTML(), replacementFor)
    if (hasDiagrams(html)) void inlineDiagrams(html).then(use)
    else use(html)
  }

  function withHtmlDocument(use: (documentHtml: string) => void): void {
    visualSync?.flush()
    const title = activeDoc(set).name
    withRenderedHtml((html) => use(buildHtmlDocument(title, html)))
  }

  function exportHtml(): void {
    const name = activeDoc(set).name.replace(/\.[^.]+$/, '') || 'document'
    withHtmlDocument((documentHtml) => saveHtml(name, documentHtml))
  }

  function saveHtml(name: string, documentHtml: string): void {
    downloadText(`${name}.html`, documentHtml, 'text/html')
    toast(t('md.exported', { name: `${name}.html` }))
  }

  async function copyAsHtml(): Promise<void> {
    const markdown = sourceText()
    const html = await new Promise<string>(withRenderedHtml)
    const ok = await copyHtml(html, markdown)
    toast(ok ? t('md.copiedHtml') : t('msg.clipboard'), !ok)
  }

  function adjustFont(delta: number): void {
    fontSize = stepFontSize(fontSize, delta)
    applyPrefs()
  }

  function cycleColumnWidth(): void {
    width = cycleWidth(width)
    applyPrefs()
  }

  // ── Source view split (markdown | preview) ──
  // Toast UI renders a 1px splitter between the two halves; we turn it into a drag handle and
  // drive both widths from --md-split. A small button on the divider restores 50/50.
  const mdContainer = host.querySelector<HTMLElement>('.toastui-editor-md-container')
  const splitter = host.querySelector<HTMLElement>('.toastui-editor-md-splitter')
  const splitReset = el(
    'button',
    { class: 'md-split-reset', type: 'button' },
    '⇔',
  )

  function setSplit(next: number, persist = true): void {
    split = clampSplit(next)
    element.style.setProperty('--md-split', `${split}%`)
    splitReset.hidden = split === SPLIT_DEFAULT
    splitter?.setAttribute('aria-valuenow', String(Math.round(split)))
    if (persist) writeStored(SPLIT_KEY, String(split))
  }

  function resetSplit(): void {
    setSplit(SPLIT_DEFAULT)
  }

  if (mdContainer && splitter) {
    mdContainer.classList.add('md-split-host')
    mdContainer.append(splitReset)
    Object.assign(splitter, { tabIndex: 0 })
    splitter.setAttribute('role', 'separator')
    splitter.setAttribute('aria-orientation', 'vertical')
    splitter.setAttribute('aria-valuemin', String(SPLIT_MIN))
    splitter.setAttribute('aria-valuemax', String(SPLIT_MAX))

    splitter.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return
      ev.preventDefault()
      splitter.setPointerCapture(ev.pointerId)
      mdContainer.classList.add('md-split-dragging')
      const rect = mdContainer.getBoundingClientRect()
      const move = (e: PointerEvent): void => {
        if (rect.width > 0) setSplit(((e.clientX - rect.left) / rect.width) * 100, false)
      }
      const end = (): void => {
        splitter.removeEventListener('pointermove', move)
        mdContainer.classList.remove('md-split-dragging')
        writeStored(SPLIT_KEY, String(split))
      }
      splitter.addEventListener('pointermove', move)
      splitter.addEventListener('pointerup', end, { once: true })
      splitter.addEventListener('pointercancel', end, { once: true })
    })
    splitter.addEventListener('dblclick', resetSplit)
    splitter.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowLeft') setSplit(split - SPLIT_KEY_STEP)
      else if (ev.key === 'ArrowRight') setSplit(split + SPLIT_KEY_STEP)
      else if (ev.key === 'Home' || ev.key === 'Enter') resetSplit()
      else return
      ev.preventDefault()
    })
    splitReset.addEventListener('click', resetSplit)

    // The right half becomes a second, editable WYSIWYG editor kept in step with the source.
    visualPane = createVisualPane({ dark, onEdit: () => visualSync?.visualChanged() })
    visualSync = createVisualSync({
      source: { getMarkdown: () => editor.getMarkdown(), setMarkdown: (text) => editor.setMarkdown(text, false) },
      visual: visualPane,
      isActive: () => !clean,
      delayMs: VISUAL_SYNC_DELAY_MS,
    })
    mdContainer.classList.add('md-has-visual')
    mdContainer.append(visualPane.element)
  }
  setSplit(split, false)

  // Right-click in the rendered text (preview or WYSIWYG): a link opens in a new browser tab, and an
  // image that did not load can be taken from a file, a folder or an address.
  host.addEventListener('contextmenu', (ev) => {
    if (!(ev.target instanceof Element)) return
    const url = webUrl(ev.target.closest('a[href]')?.getAttribute('href') ?? null)
    const images = imageMenuItems(imageFix, ev.target)
    const open = (): void => void window.open(url ?? '', '_blank', 'noopener,noreferrer')
    const items = url ? [...images, { label: t('md.openLinkNewTab'), run: open }] : images
    if (items.length === 0) return
    ev.preventDefault()
    ev.stopPropagation()
    showMenu(items, { x: ev.clientX, y: ev.clientY }, t(images.length > 0 ? 'md.img.menuAria' : 'md.linkMenuAria'))
  })

  // ── wiring ──
  outlineBtn.addEventListener('click', () => setOutlineVisible(Boolean(outline.hidden)))
  findBtn.addEventListener('click', () => findBar.open(false))
  findAllBtn.addEventListener('click', () => docSearch.toggle())
  cleanBtn.addEventListener('click', () => setClean(!clean))
  smallerBtn.addEventListener('click', () => adjustFont(-1))
  largerBtn.addEventListener('click', () => adjustFont(1))
  widthBtn.addEventListener('click', cycleColumnWidth)
  imagesBtn.addEventListener('click', () => setImagePrefs({ ...imagePrefs, load: !imagePrefs.load }))
  imageBase.addEventListener('change', () => setImagePrefs({ ...imagePrefs, base: imageBase.value.trim() }))
  // The debounced save may not have run yet: flush the latest text before the page goes away.
  window.addEventListener('pagehide', () => {
    window.clearTimeout(sideTimer)
    sourceText()
    session.persist()
  })

  function setImagePrefs(next: ImagePrefs): void {
    imagePrefs = next
    writeStored(IMG_LOAD_KEY, next.load ? '1' : '0')
    writeStored(IMG_BASE_KEY, next.base === '' ? null : next.base)
    imageLoader.update(next)
    renderImageControls()
  }

  function renderImageControls(): void {
    imagesBtn.setAttribute('aria-pressed', String(imagePrefs.load))
    setIconButton(imagesBtn, imagePrefs.load ? 'image' : 'imageOff', t(imagePrefs.load ? 'md.imagesOn' : 'md.imagesOff'))
    imageBase.hidden = !imagePrefs.load
    imageBase.value = imagePrefs.base
    imageBase.placeholder = t('md.imageBasePh')
    imageBase.title = t('md.imageBase')
    imageBase.setAttribute('aria-label', t('md.imageBase'))
  }

  function renderWidthBtn(): void {
    setIconButton(widthBtn, WIDTH_ICONS[width], t('md.width', { w: t(`width.${width}`) }))
  }

  function renderCleanBtn(): void {
    if (clean) setIconButton(cleanBtn, 'code', t('md.sourceTip'), t('md.source'))
    else setIconButton(cleanBtn, 'book', t('md.readEditTip'), t('md.readEdit'))
  }

  /** Keys in the hint follow the platform (⌘ on a Mac) and any rebinding. */
  function renderHint(): void {
    hint.textContent = t('md.hint', { palette: keyHint('view.palette'), find: keyHint('md.find'), focus: keyHint('view.focus') })
  }

  applyPrefs()
  loadActive()
  void session.hydrate()
  // Tab tooltips and the hint show the current shortcuts.
  withShortcuts(renderDocTabs)
  withShortcuts(renderHint)

  // Static chrome and every piece of rendered text follow the UI language.
  localized(() => {
    disk.localize()
    renderHint()
    outlineList.setAttribute('aria-label', t('md.outlineAria'))
    splitReset.title = t('md.splitReset')
    splitReset.setAttribute('aria-label', t('md.splitResetAria'))
    splitter?.setAttribute('aria-label', t('md.splitAria'))
    renderWidthBtn()
    renderImageControls()
    renderCleanBtn()
    renderDocTabs()
    refreshStatus()
    if (!outline.hidden) refreshOutline()
  })

  const commands = (): Command[] => [
    { id: 'md.refresh', title: t('md.cmd.refresh'), run: disk.refresh },
    { id: 'md.refreshAll', title: t('md.cmd.refreshAll'), run: disk.refreshAll },
    { id: 'md.clean', title: t('md.cmd.clean'), run: () => setClean(!clean) },
    { id: 'md.outline', title: t('md.cmd.outline'), run: () => setOutlineVisible(Boolean(outline.hidden)) },
    { id: 'md.find', title: t('md.cmd.find'), run: () => findBar.open(false) },
    { id: 'md.findAll', title: t('md.cmd.findAll'), run: () => docSearch.open() },
    { id: 'md.replace', title: t('md.cmd.replace'), run: () => findBar.open(true) },
    { id: 'md.new', title: t('md.cmd.new'), run: newDocument },
    { id: 'md.duplicate', title: t('md.cmd.duplicate'), run: () => duplicateById(set.activeId) },
    { id: 'md.close', title: t('md.cmd.close'), run: () => closeById(set.activeId) },
    { id: 'md.nextDoc', title: t('md.cmd.nextDoc'), run: () => cycleDoc(1) },
    { id: 'md.prevDoc', title: t('md.cmd.prevDoc'), run: () => cycleDoc(-1) },
    { id: 'md.export', title: t('md.cmd.export'), run: exportHtml },
    { id: 'md.copy', title: t('md.cmd.copy'), run: () => void copyAsHtml() },
    { id: 'md.print', title: t('md.cmd.print'), run: () => withHtmlDocument(printHtml) },
    { id: 'md.bigger', title: t('md.cmd.bigger'), run: () => adjustFont(1) },
    { id: 'md.smaller', title: t('md.cmd.smaller'), run: () => adjustFont(-1) },
    { id: 'md.width', title: t('md.cmd.width'), run: cycleColumnWidth },
    { id: 'md.images', title: t('md.cmd.images'), run: () => setImagePrefs({ ...imagePrefs, load: !imagePrefs.load }) },
    { id: 'md.plantuml', title: t('md.cmd.plantuml'), run: () => setPlantUmlAllowed(!plantUmlAllowed()) },
    { id: 'md.split-reset', title: t('md.cmd.split'), run: resetSplit },
  ]

  return {
    id: 'markdown',
    get label() {
      return t('tab.markdown')
    },
    kind: KIND,
    multiDoc: true,
    element,
    commands,
    setDark(isDark: boolean): void {
      host
        .querySelectorAll('.toastui-editor-defaultUI')
        .forEach((node) => node.classList.toggle('toastui-editor-dark', isDark))
    },
    open(file: OpenedFile): void {
      if (file.sample) {
        // The same sample opened again (and untouched): just bring its tab forward.
        const existing = set.docs.find((d) => session.isEphemeral(d.id) && !d.handle && !isDocDirty(d) && d.name === file.name)
        if (existing) {
          switchTo(existing.id)
          return
        }
      }
      const doc = makeDoc(file.name, file.text, file.handle)
      if (file.sample) session.markEphemeral(doc.id)
      if (file.handle && file.lastModified !== undefined) disk.setStamp(doc.id, file.lastModified)
      const current = activeDoc(set)
      const replaceable = !current.handle && !isDocDirty(current) && current.name === DEFAULT_NAME
      set = replaceable ? { ...replaceDoc(set, current.id, doc), activeId: doc.id } : addDoc(set, doc)
      loadActive()
    },
    snapshot() {
      const current = activeDoc(set)
      return { name: current.name, text: sourceText(), handle: current.handle }
    },
    captureSave() {
      const text = sourceText()
      const { id, name, handle } = activeDoc(set)
      return {
        snapshot: { name, text, handle },
        complete: (saved) => completeSave(id, text, saved),
      }
    },
    markSaved(savedName: string, savedHandle: FileHandleLike | null): void {
      const id = activeDoc(set).id
      const text = sourceText()
      set = updateText(set, id, text)
      completeSave(id, text, { name: savedName, handle: savedHandle })
    },
    isDirty: () => set.docs.some(isDocDirty),
    onChange(listener: () => void): void {
      listeners.push(listener)
    },
  }
}
