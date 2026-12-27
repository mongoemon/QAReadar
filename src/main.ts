import { TAB_GROUPS, orderByGroups } from './lib/toolGroups'
import './style.css'
import type { Command } from './lib/commands'
import { attachChangelog } from './ui/changelog'
import { createFeedbackDialog } from './ui/feedbackDialog'
import { readStored, writeStored } from './lib/safeStorage'
import { isThemePref, nextTheme, resolveDark, type ThemePref } from './lib/theme'
import { getLang, localized, nextLang, setLang, t, type MessageKey } from './lib/i18n'
import { el } from './ui/dom'
import { attachFileDrop } from './ui/dragDrop'
import { createFileActions } from './ui/fileActions'
import { createShortcutHandler } from './ui/shortcutDispatcher'
import { icon, iconButton, setIconButton, type IconName } from './ui/icons'
import { createCurlTab } from './ui/curlTab'
import { createJsonTab } from './ui/jsonTab'
import { createLocatorTab } from './ui/locatorTab'
import { createMarkdownTab } from './ui/markdownTab'
import { createMergeTab } from './ui/mergeTab'
import { createPdfTab } from './ui/pdfTab'
import { createPalette } from './ui/palette'
import { createTextTab } from './ui/textTab'
import { createYoutubeTab } from './ui/youtubeTab'
import { STARTER_CSV, STARTER_CURL, STARTER_HTML, STARTER_JSON, STARTER_MARKDOWN, STARTER_MERGE, STARTER_TEXT, type Starter } from './lib/samples'
import { closeMenu, showMenu } from './ui/menu'
import { shortcutLabel, withShortcuts } from './lib/shortcuts'
import { createShortcutsDialog, type ShortcutGroup } from './ui/shortcutsDialog'
import { toast } from './ui/toast'
import type { TabController } from './ui/types'
import { createUsageReporter } from './lib/usage'
import { attachUsageConsent } from './ui/usageConsent'

const THEME_KEY = 'mdreadar:theme'

const root = document.getElementById('app')
if (!root) throw new Error('#app container not found')

const markdownTab = createMarkdownTab()
const jsonTab = createJsonTab()
const locatorTab = createLocatorTab()
// Text sits after Markdown, so .txt keeps opening in Markdown; logs, CSV, YAML… open here.
const textTab = createTextTab()
const mergeTab = createMergeTab(STARTER_MERGE)
const pdfTab = createPdfTab()
const curlTab = createCurlTab()
const youtubeTab = createYoutubeTab()
// Tab order follows the groups (Documents, Data, Tools), so next/previous tab walks them in turn.
let tabs: readonly TabController[] = orderByGroups([markdownTab, textTab, jsonTab, locatorTab, mergeTab, pdfTab, curlTab, youtubeTab])
let active: TabController = tabs[0]

const files = createFileActions({ tabs: () => tabs, active: () => active, activate })

// ── chrome ────────────────────────────────────────────────────────────────
const TAB_ICONS: Partial<Record<string, IconName>> = { markdown: 'fileText', json: 'braces', locator: 'crosshair', merge: 'gitCompare', text: 'notepad', pdf: 'filePdf', curl: 'send', youtube: 'play' }
const iconSlot = el('span', { class: 'tool-icon' })
const toolName = el('span', {})
const toolSwitch = el('button', { class: 'tool-switch', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, iconSlot, toolName, icon('chevronDown', 14))
toolSwitch.lastElementChild?.classList.add('caret')

/** The open tool's icon and name on the switch; called on every change of tool, language or key binding. */
function renderToolSwitch(): void {
  iconSlot.replaceChildren(icon(TAB_ICONS[active.id] ?? 'fileText'))
  toolName.textContent = active.label
  const key = shortcutLabel('view.tools')
  toolSwitch.title = key ? `${t('tabs.aria')} (${key})` : t('tabs.aria')
}

/** One dropdown for every tool, under Documents / Data / Tools headings. */
function openToolMenu(): void {
  if (closeMenu()) return
  const items = TAB_GROUPS.flatMap((group) =>
    tabs
      .filter((tab) => group.members.includes(tab.id))
      .map((tab, i) => ({
        label: tab.label,
        icon: TAB_ICONS[tab.id] ?? 'fileText',
        hint: shortcutLabel(`tab.${tab.id}`),
        current: tab === active,
        section: i === 0 ? t(group.label) : undefined,
        run: () => activate(tab),
      })),
  )
  showMenu(items, toolSwitch, t('tabs.aria'))
}
toolSwitch.addEventListener('click', openToolMenu)

const chipName = el('span', { class: 'chip-name' })
const chipDot = el('span', { class: 'chip-dot' })
const chip = el('div', { class: 'chip' }, chipDot, chipName)

const samplesBtn = iconButton('sample', () => t('top.samplesTip'), { variant: 'ghost samples-btn', text: () => t('top.samples'), shortcut: () => shortcutLabel('file.samples'), attrs: { 'aria-haspopup': 'menu', 'aria-expanded': 'false' } })
const openBtn = iconButton('open', () => t('top.open'), { variant: 'ghost', shortcut: () => shortcutLabel('file.open') })
const openFolderBtn = iconButton('folder', () => t('top.openFolder'), { variant: 'ghost', shortcut: () => shortcutLabel('file.openFolder') })
const recentBtn = iconButton('recent', () => t('top.recent'), { variant: 'ghost', shortcut: () => shortcutLabel('file.recent') })
const saveBtn = iconButton('save', () => t('top.save'), { variant: 'primary', text: () => t('top.save'), shortcut: () => shortcutLabel('file.save') })
const saveAsBtn = iconButton('saveAs', () => t('top.saveAs'), { variant: 'ghost', shortcut: () => shortcutLabel('file.saveas') })
const themeBtn = iconButton('monitor', '', { variant: 'ghost' })
const langBtn = iconButton('languages', () => t('top.lang'), { variant: 'ghost lang-btn', text: () => getLang().toUpperCase(), shortcut: () => shortcutLabel('view.lang') })
const focusBtn = iconButton('focus', () => t('top.focus'), { variant: 'ghost', shortcut: () => shortcutLabel('view.focus') })
const commandBtn = iconButton('command', () => t('top.command'), { variant: 'ghost', shortcut: () => shortcutLabel('view.palette') })
const shortcutsBtn = iconButton('keyboard', () => t('top.shortcuts'), { variant: 'ghost', shortcut: () => shortcutLabel('help.shortcuts') })
const feedbackBtn = iconButton('lifeBuoy', () => t('fb.top'), { variant: 'ghost' })
const THEME_ICONS: Record<ThemePref, IconName> = { auto: 'monitor', light: 'sun', dark: 'moon' }

const REPO_URL = 'https://github.com/mongoemon/QAReadar'
const GITHUB_ICON_PATH =
  'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z'

function githubLink(): HTMLAnchorElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '20')
  svg.setAttribute('height', '20')
  svg.setAttribute('fill', 'currentColor')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', GITHUB_ICON_PATH)
  svg.append(path)
  const link = el('a', { class: 'github-link', href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, svg)
  localized(() => {
    link.setAttribute('aria-label', t('top.githubAria'))
    link.title = t('top.github')
  })
  return link
}

const PLATFORM = (window as unknown as { qaDesktop?: unknown }).qaDesktop ? 'Desktop' : 'Web'

// Opt-in statistics (which tool is opened; see docs/PRIVACY.md). Paste the Worker URL here after
// deploying analytics-worker/ (e.g. https://qareadar-stats.<account>.workers.dev/e). While empty
// the app never asks and never sends anything.
const usage = createUsageReporter({
  endpoint: '',
  version: __APP_VERSION__,
  platform: PLATFORM,
  storage: { get: readStored, set: writeStored },
})

const feedback = createFeedbackDialog({
  version: __APP_VERSION__,
  usage,
  repoUrl: REPO_URL,
  // Paste the Apps Script web app URL here after deploying apps-script/Feedback.gs (see its header).
  // While empty, the form offers "Open as a GitHub issue" only.
  endpoint: '',
  qrSrc: './promptpay-qr.png',
  platform: PLATFORM,
})
feedbackBtn.addEventListener('click', feedback.open)

const versionBadge = el('button', { class: 'version', type: 'button' }, `v${__APP_VERSION__}`)
localized(() => {
  versionBadge.title = t('version.title', { v: __APP_VERSION__ })
  versionBadge.setAttribute('aria-label', t('version.aria', { v: __APP_VERSION__ }))
})
const changelog = attachChangelog(versionBadge, __APP_VERSION__)

const header = el(
  'header',
  { class: 'topbar' },
  el(
    'div',
    { class: 'brand-wrap' },
    el('h1', { class: 'brand' }, 'QAReadar'),
    versionBadge,
  ),
  toolSwitch,
  chip,
  el('div', { class: 'actions' }, samplesBtn, openBtn, openFolderBtn, recentBtn, saveAsBtn, saveBtn, el('span', { class: 'actions-sep', 'aria-hidden': 'true' }), themeBtn, langBtn, focusBtn, shortcutsBtn, commandBtn, feedbackBtn, githubLink()),
)
const main = el('main', { class: 'stage' }, ...tabs.map((tab) => tab.element))
const toastHost = el('div', { id: 'toast', class: 'toast', role: 'status' })
toastHost.hidden = true
const zenExit = iconButton('exitFocus', () => t('zen.exit'), { variant: 'ghost zen-exit', shortcut: () => ['Esc', shortcutLabel('view.focus')].filter(Boolean).join(' / ') })
zenExit.hidden = true
root.append(header, main, toastHost, zenExit)

// ── theme ─────────────────────────────────────────────────────────────────
const storedTheme = readStored(THEME_KEY)
let themePref: ThemePref = isThemePref(storedTheme) ? storedTheme : 'auto'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

function applyTheme(): void {
  if (themePref === 'auto') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.dataset.theme = themePref
  const dark = resolveDark(themePref, systemDark.matches)
  for (const tab of tabs) tab.setDark?.(dark)
  renderThemeBtn()
}

function renderThemeBtn(): void {
  setIconButton(themeBtn, THEME_ICONS[themePref], t('top.theme', { theme: t(`theme.${themePref}`) }), undefined, shortcutLabel('view.theme'))
}

function cycleTheme(): void {
  themePref = nextTheme(themePref)
  writeStored(THEME_KEY, themePref)
  applyTheme()
}

systemDark.addEventListener('change', applyTheme)

// ── language ──────────────────────────────────────────────────────────────
const cycleLang = (): void => setLang(nextLang(getLang()))
localized(() => {
  renderToolSwitch()
  chipDot.title = t('chip.unsaved')
  renderThemeBtn()
})
withShortcuts(renderThemeBtn)
withShortcuts(renderToolSwitch)

// ── focus mode ────────────────────────────────────────────────────────────
function setFocusMode(on: boolean): void {
  document.body.classList.toggle('zen', on)
  zenExit.hidden = !on
}
const toggleFocusMode = (): void => setFocusMode(!document.body.classList.contains('zen'))

function refreshChip(): void {
  chipName.textContent = active.snapshot().name
  chipDot.hidden = !active.isDirty()
}

function activate(tab: TabController): void {
  active = tab
  for (const other of tabs) other.element.hidden = other !== tab
  renderToolSwitch()
  refreshChip()
  usage.track(tab.id)
}

// ── samples (nothing is preloaded: each tool's example opens on demand) ──
interface Sample {
  readonly id: string
  readonly label: MessageKey
  readonly icon: IconName
  readonly tab: TabController
  /** Single file opened into the tab; absent for the merge pair. */
  readonly file?: Starter
}
const SAMPLES: readonly Sample[] = [
  { id: 'markdown', label: 'sample.markdown', icon: 'fileText', tab: markdownTab, file: STARTER_MARKDOWN },
  { id: 'text', label: 'sample.text', icon: 'notepad', tab: textTab, file: STARTER_TEXT },
  { id: 'csv', label: 'sample.csv', icon: 'table', tab: textTab, file: STARTER_CSV },
  { id: 'json', label: 'sample.json', icon: 'braces', tab: jsonTab, file: STARTER_JSON },
  { id: 'locator', label: 'sample.locator', icon: 'crosshair', tab: locatorTab, file: STARTER_HTML },
  { id: 'merge', label: 'sample.merge', icon: 'gitCompare', tab: mergeTab },
  { id: 'curl', label: 'sample.curl', icon: 'send', tab: curlTab, file: STARTER_CURL },
]

function openSample(sample: Sample): void {
  if (!sample.file) {
    if (mergeTab.isDirty() && !window.confirm(t('confirm.replaceTab'))) return
    mergeTab.loadSample()
    activate(mergeTab)
    toast(t('sample.loaded', { name: `${STARTER_MERGE.manual.fileName} ↔ ${STARTER_MERGE.automate.fileName}` }))
    return
  }
  // Unsaved and unlinked, so the first Save asks where to put it; never added to Recent.
  const { tab, file } = sample
  if (!tab.multiDoc && tab.isDirty() && !window.confirm(t('confirm.replaceTab'))) return
  tab.open({ name: file.fileName, text: file.text, handle: null, sample: true })
  activate(tab)
  toast(t('sample.loaded', { name: file.fileName }))
}

function openSamplesMenu(): void {
  if (closeMenu()) return
  showMenu(
    SAMPLES.map((sample) => ({ label: t(sample.label), icon: sample.icon, run: () => openSample(sample) })),
    samplesBtn,
    t('top.samples'),
  )
}

/** App-wide commands: in the palette, and bindable in the shortcut editor. */
function globalCommands(): Command[] {
  const step = (by: number) => (): void => activate(tabs[(tabs.indexOf(active) + by + tabs.length) % tabs.length])
  return [
    { id: 'file.open', title: t('cmd.open'), run: () => void files.open() },
    { id: 'file.openFolder', title: t('cmd.openFolder'), run: () => void files.openFolder() },
    { id: 'file.save', title: t('cmd.save'), run: () => void files.save(false) },
    { id: 'file.saveas', title: t('cmd.saveAs'), run: () => void files.save(true) },
    { id: 'file.recent', title: t('cmd.recentList'), run: () => palette.open(t('palette.recentQuery')) },
    { id: 'file.samples', title: t('cmd.samples'), run: openSamplesMenu },
    ...tabs.map((tab): Command => ({
      id: `tab.${tab.id}`,
      title: t('cmd.goTab', { tab: tab.label }),
      run: () => activate(tab),
    })),
    { id: 'view.tools', title: t('cmd.toolMenu'), run: openToolMenu },
    { id: 'tab.next', title: t('cmd.nextTab'), run: step(1) },
    { id: 'tab.prev', title: t('cmd.prevTab'), run: step(-1) },
    { id: 'view.palette', title: t('cmd.palette'), run: () => palette.open() },
    { id: 'view.theme', title: t('cmd.theme'), run: cycleTheme },
    { id: 'view.focus', title: t('cmd.focus'), run: toggleFocusMode },
    { id: 'view.lang', title: t('cmd.lang'), run: cycleLang },
    { id: 'help.shortcuts', title: t('cmd.shortcuts'), run: () => shortcuts.open() },
    { id: 'help.feedback', title: t('fb.cmd'), run: feedback.open },
    { id: 'help.changelog', title: t('cmd.changelog', { v: __APP_VERSION__ }), run: changelog.open },
    ...SAMPLES.map((sample): Command => ({
      id: `sample.${sample.id}`,
      title: t('cmd.sample', { name: t(sample.label) }),
      run: () => openSample(sample),
    })),
  ]
}

/** Palette hints always show the live binding, on this machine's keys. */
const withHint = (command: Command): Command => ({ ...command, hint: shortcutLabel(command.id) })

const palette = createPalette((): Command[] =>
  [
    ...globalCommands().filter((c) => c.id !== 'view.palette'),
    ...files.recents().map((stored): Command => ({
      id: `recent.${stored.entry.id}`,
      title: t('cmd.recent', { name: stored.entry.name }),
      run: () => void files.openRecent(stored),
    })),
    ...(active.commands?.() ?? []),
  ].map(withHint),
)

const shortcuts = createShortcutsDialog((): ShortcutGroup[] => [
  { title: t('sc.general'), commands: globalCommands() },
  ...tabs.flatMap((tab) => {
    const commands = tab.commands?.() ?? []
    return commands.length ? [{ title: tab.label, commands }] : []
  }),
])

for (const tab of tabs) tab.onChange(() => tab === active && refreshChip())
samplesBtn.addEventListener('click', openSamplesMenu)
openBtn.addEventListener('click', files.open)
openFolderBtn.addEventListener('click', files.openFolder)
recentBtn.addEventListener('click', () => palette.open(t('palette.recentQuery')))
saveBtn.addEventListener('click', () => files.save(false))
saveAsBtn.addEventListener('click', () => files.save(true))
themeBtn.addEventListener('click', cycleTheme)
langBtn.addEventListener('click', cycleLang)
focusBtn.addEventListener('click', () => setFocusMode(true))
commandBtn.addEventListener('click', () => palette.open())
shortcutsBtn.addEventListener('click', () => shortcuts.open())
zenExit.addEventListener('click', () => setFocusMode(false))

// Capture phase: see createShortcutHandler.
window.addEventListener(
  'keydown',
  createShortcutHandler({
    isEditingShortcuts: () => shortcuts.isOpen(),
    isPaletteOpen: () => palette.isOpen(),
    isZen: () => document.body.classList.contains('zen'),
    exitZen: () => setFocusMode(false),
    activeTab: () => active.id,
    commands: () => [...(active.commands?.() ?? []), ...globalCommands()],
  }),
  true,
)

attachFileDrop(window, { run: (action) => void files.guarded(action), open: files.openDropped })

window.addEventListener('beforeunload', (ev) => {
  if (tabs.some((tab) => tab.isDirty())) ev.preventDefault()
})

applyTheme()
activate(active)
attachUsageConsent(usage)
void files.refreshRecents()

// Offline support is best-effort: a failed registration must not affect the app.
// Web only: the desktop app is already local, and on file:// a worker stops the page from loading.
if (import.meta.env.PROD && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  })
}
