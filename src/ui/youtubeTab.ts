import { captureTextSave } from './saveTarget'
// YouTube tab: paste a link, read every subtitle line, and follow the video — the line being spoken
// is highlighted, and clicking a line jumps there. The picture can be flipped for practising from a
// mirrored view. Subtitles can be saved as .srt and an .srt/.vtt file can be opened onto the current
// video — that is how the web build, which cannot fetch from YouTube, gets its subtitles.
import type { Command } from '../lib/commands'
import { openTextFile, saveTextFile, type FileHandleLike, type FileKind, type OpenedFile } from '../lib/fileAccess'
import { localized, t } from '../lib/i18n'
import { SendError, isDesktop } from '../lib/curl/send'
import { activeCueIndex, parseSrt, toSrt, type Cue } from '../lib/youtube/cues'
import { TranscriptError, fetchCues, fetchVideoInfo, preferredTrack, type CaptionTrack } from '../lib/youtube/transcript'
import { parseVideoId } from '../lib/youtube/videoId'
import { readStored, writeStored } from '../lib/safeStorage'
import { copyText } from './clipboard'
import { el } from './dom'
import { iconButton, setIconButton } from './icons'
import { toast } from './toast'
import type { TabController } from './types'
import { createCueList } from './youtube/cueList'
import { createPlayer } from './youtube/player'

const KIND: FileKind = { description: 'Subtitles', mime: 'application/x-subrip', extensions: ['srt'] }
const OPEN_KIND: FileKind = { ...KIND, extensions: ['srt', 'vtt'] }
const DEFAULT_NAME = 'subtitles.srt'
const FILE_OPTION = '-1'
const MIN_RATE = 0.25
const MAX_RATE = 2
const RATE_STEP = 0.05
const rounded = (rate: number): number => Math.round(rate * 100) / 100
export const stepRate = (rate: number, direction: 1 | -1): number => Math.min(MAX_RATE, Math.max(MIN_RATE, rounded(rate + direction * RATE_STEP)))
const VIEW_KEY = 'qareadar:youtube-view'

const LAYOUT_KEY = 'qareadar:youtube-layout'
/** Where the picture and the subtitles sit; see styles/youtube.css. */
export const LAYOUTS = ['side', 'side-right', 'wide', 'stack', 'stack-up', 'float'] as const
export type Layout = (typeof LAYOUTS)[number]
const asLayout = (value: string | null): Layout => LAYOUTS.find((layout) => layout === value) ?? 'side'

/** All: every line of the video. Now: only the line being spoken. */
type View = 'all' | 'now'

const errorText = (error: unknown): string => {
  if (error instanceof TranscriptError) return t(`yt.err.${error.code}`, { detail: error.message })
  if (error instanceof SendError) {
    if (error.code !== 'network') return t(`yt.err.${error.code}`)
    return t(isDesktop() ? 'yt.err.network' : 'yt.err.web', { detail: error.message })
  }
  return error instanceof Error ? error.message : String(error)
}

const fileSafe = (title: string): string => title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)

export function createYoutubeTab(): TabController {
  const listeners: Array<() => void> = []
  let cues: readonly Cue[] = []
  let tracks: readonly CaptionTrack[] = []
  let videoId = ''
  let name = DEFAULT_NAME
  let documentVersion = 0
  let title = ''
  let fileName: string | null = null
  let handle: FileHandleLike | null = null
  let flipH = false
  let flipV = false
  let status: () => string = () => t('yt.empty')
  let loading: AbortController | null = null
  let layout: Layout = asLayout(readStored(LAYOUT_KEY))
  let view: View = readStored(VIEW_KEY) === 'now' ? 'now' : 'all'
  let nowIndex = -1
  let rate = 1
  let source: CaptionTrack | null = null

  const input = el('input', { class: 'curl-input yt-url', type: 'text', spellcheck: 'false', autocomplete: 'off' })
  const loadBtn = el('button', { class: 'btn primary', type: 'button' })
  const layoutSelect = el('select', { class: 'curl-input yt-layout' })
  const trackSelect = el('select', { class: 'curl-input yt-track' })
  const slowerBtn = iconButton('minus', () => t('yt.slower'), { variant: 'small ghost' })
  const fasterBtn = iconButton('plus', () => t('yt.faster'), { variant: 'small ghost' })
  const rateBtn = el('button', { class: 'btn ghost small yt-rate', type: 'button' })
  const fullscreenBtn = iconButton('focus', () => t('yt.fullscreen'), { variant: 'small ghost' })
  const flipHBtn = iconButton('flipHorizontal', () => t('yt.flipH'), { variant: 'small ghost', attrs: { 'aria-pressed': 'false' } })
  const flipVBtn = iconButton('flipVertical', () => t('yt.flipV'), { variant: 'small ghost', attrs: { 'aria-pressed': 'false' } })
  const follow = el('input', { type: 'checkbox', checked: '' })
  const copyBtn = iconButton('copy', () => t('yt.copy'), { variant: 'small ghost' })
  const openSubBtn = iconButton('open', () => t('yt.openSubs'), { variant: 'small ghost' })
  const downloadBtn = iconButton('download', () => t('yt.download'), { variant: 'small ghost' })
  const sourceNote = el('p', { class: 'yt-source' })
  const statusLine = el('p', { class: 'json-status yt-status', role: 'status' })
  const allBtn = el('button', { class: 'btn ghost small', type: 'button' })
  const nowBtn = el('button', { class: 'btn ghost small', type: 'button' })
  const nowText = el('p', { class: 'yt-now', 'aria-live': 'off' })
  const followLabel = el('label', { class: 'curl-option' }, follow, el('span', {}))

  const player = createPlayer(
    (seconds) => showAt(activeCueIndex(cues, seconds)),
    () => t('yt.playerTitle'),
    (next) => {
      rate = rounded(next)
      renderRate()
    },
  )
  const list = createCueList((cue) => {
    if (videoId) player.seek(cue.start)
  })
  player.clear()

  const left = el(
    'div',
    { class: 'json-col yt-left' },
    el('div', { class: 'pane-bar' }, input, loadBtn, layoutSelect),
    player.element,
    el('div', { class: 'pane-bar' }, trackSelect, slowerBtn, rateBtn, fasterBtn, flipHBtn, flipVBtn, fullscreenBtn),
  )
  const right = el('div', { class: 'json-col yt-right' }, statusLine, sourceNote, el('div', { class: 'pane-bar' }, allBtn, nowBtn, followLabel, openSubBtn, downloadBtn, copyBtn), list.element, nowText)
  const element = el('section', { class: 'pane json-pane yt-pane' }, left, right)

  const notify = (): void => listeners.forEach((listener) => listener())

  function showAt(index: number): void {
    list.highlight(index, follow.checked && view === 'all')
    if (index === nowIndex) return
    nowIndex = index
    nowText.textContent = index >= 0 ? cues[index].text : ''
  }

  function setLayout(next: Layout): void {
    layout = next
    writeStored(LAYOUT_KEY, layout)
    element.setAttribute('data-layout', layout)
    layoutSelect.value = layout
    if (view === 'all') list.reveal()
  }

  function setView(next: View): void {
    view = next
    writeStored(VIEW_KEY, view)
    list.element.hidden = view !== 'all'
    nowText.hidden = view !== 'now'
    followLabel.hidden = view !== 'all'
    allBtn.setAttribute('aria-pressed', String(view === 'all'))
    nowBtn.setAttribute('aria-pressed', String(view === 'now'))
    if (view === 'all') list.reveal()
  }

  /** Say where the subtitles come from: written by the owner, or guessed by speech recognition. */
  function renderSource(): void {
    sourceNote.hidden = source === null || cues.length === 0
    sourceNote.setAttribute('data-kind', source?.auto ? 'auto' : 'owner')
    sourceNote.textContent = source ? t(source.auto ? 'yt.sourceAuto' : 'yt.sourceOwner', { name: source.name }) : ''
  }

  function renderStatus(): void {
    renderSource()
    statusLine.textContent = status()
    copyBtn.disabled = cues.length === 0
    downloadBtn.disabled = cues.length === 0
  }

  function setStatus(next: () => string, kind = ''): void {
    status = next
    statusLine.setAttribute('data-kind', kind)
    renderStatus()
  }

  function renderTracks(selected: CaptionTrack | null): void {
    const fromFile = fileName === null ? [] : [Object.assign(el('option', { value: FILE_OPTION }, fileName), { selected: true })]
    trackSelect.replaceChildren(
      ...fromFile,
      ...tracks.map((track, i) => {
        const option = el('option', { value: String(i) }, track.auto ? t('yt.auto', { name: track.name }) : track.name)
        option.selected = fileName === null && track === selected
        return option
      }),
    )
    trackSelect.hidden = tracks.length === 0
  }

  function showCues(next: readonly Cue[]): void {
    cues = next
    nowIndex = -1
    nowText.textContent = ''
    list.show(cues)
    setStatus(() => t('yt.count', { n: cues.length }))
    notify()
  }

  async function loadTrack(track: CaptionTrack, signal: AbortSignal): Promise<void> {
    setStatus(() => t('yt.loading'))
    const found = await fetchCues(track, signal)
    if (signal.aborted) return
    source = track
    fileName = null
    showCues(found)
  }

  async function load(): Promise<void> {
    const id = parseVideoId(input.value)
    if (!id) {
      setStatus(() => t('yt.err.badUrl'), 'error')
      return
    }
    loading?.abort()
    const controller = new AbortController()
    loading = controller
    videoId = id
    cues = []
    tracks = []
    source = null
    fileName = null
    title = ''
    list.show([])
    renderTracks(null)
    // The video plays even when its subtitles cannot be had.
    player.clear()
    rate = 1
    renderRate()
    player.load(id)
    player.flip(flipH, flipV)
    setStatus(() => t('yt.loading'))
    try {
      const info = await fetchVideoInfo(id, controller.signal)
      if (controller.signal.aborted) return
      tracks = info.tracks
      title = fileSafe(info.title) || id
      documentVersion++
      name = `${title}.srt`
      handle = null
      const first = preferredTrack(tracks)
      renderTracks(first)
      await loadTrack(first, controller.signal)
    } catch (error) {
      if (!controller.signal.aborted) setStatus(() => errorText(error), 'error')
    } finally {
      if (loading === controller) loading = null
    }
  }

  function renderRate(): void {
    rateBtn.textContent = `${rate.toFixed(2)}×`
    rateBtn.title = t('yt.rateReset')
    slowerBtn.disabled = rate <= MIN_RATE
    fasterBtn.disabled = rate >= MAX_RATE
  }

  function setRate(next: number): void {
    if (videoId) player.setRate(next)
  }

  function toggleFullscreen(): void {
    if (!videoId) return
    player.toggleFullscreen().catch(() => toast(t('yt.fullscreenFailed'), true))
  }

  function setFlip(horizontal: boolean, vertical: boolean): void {
    flipH = horizontal
    flipV = vertical
    player.flip(flipH, flipV)
    flipHBtn.setAttribute('aria-pressed', String(flipH))
    flipVBtn.setAttribute('aria-pressed', String(flipV))
  }

  async function copy(): Promise<void> {
    const ok = await copyText(cues.map((cue) => cue.text).join('\n'))
    toast(ok ? t('yt.copied') : t('msg.clipboard'), !ok)
  }

  /** The name a saved copy gets: video title + language, so several languages do not collide. */
  const downloadName = (): string =>
    source ? `${title || videoId}.${fileSafe(source.languageCode) || 'subtitles'}${source.auto ? '.auto' : ''}.srt` : name

  async function download(): Promise<void> {
    if (cues.length === 0) return
    try {
      const saved = await saveTextFile({ name: downloadName(), text: toSrt(cues), handle: null }, KIND, true)
      if (saved) toast(t('msg.saved', { name: saved.name }))
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function openSubtitles(): Promise<void> {
    try {
      const file = await openTextFile([OPEN_KIND])
      if (file) applyFile(file)
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), true)
    }
  }

  /** A subtitle file replaces the lines but keeps the video, so it can be played along with it. */
  function applyFile(file: OpenedFile): void {
    documentVersion++
    loading?.abort()
    loading = null
    source = null
    fileName = file.name
    name = file.name
    handle = file.handle
    renderTracks(null)
    if (!videoId) player.clear()
    showCues(parseSrt(file.text))
    setStatus(() => (cues.length === 0 ? t('yt.noCues') : t(videoId ? 'yt.fromFileVideo' : 'yt.fromFile', { n: cues.length })))
  }

  loadBtn.addEventListener('click', () => void load())
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') void load()
  })
  trackSelect.addEventListener('change', () => {
    const track = tracks[Number(trackSelect.value)]
    if (!track || !videoId) return // the "from file" entry has no track behind it
    loading?.abort()
    const controller = new AbortController()
    loading = controller
    loadTrack(track, controller.signal).catch((error) => {
      if (!controller.signal.aborted) setStatus(() => errorText(error), 'error')
    })
  })
  layoutSelect.addEventListener('change', () => setLayout(asLayout(layoutSelect.value)))
  allBtn.addEventListener('click', () => setView('all'))
  nowBtn.addEventListener('click', () => setView('now'))
  slowerBtn.addEventListener('click', () => setRate(stepRate(rate, -1)))
  fasterBtn.addEventListener('click', () => setRate(stepRate(rate, 1)))
  rateBtn.addEventListener('click', () => setRate(1))
  fullscreenBtn.addEventListener('click', toggleFullscreen)
  flipHBtn.addEventListener('click', () => setFlip(!flipH, flipV))
  flipVBtn.addEventListener('click', () => setFlip(flipH, !flipV))
  copyBtn.addEventListener('click', () => void copy())
  openSubBtn.addEventListener('click', () => void openSubtitles())
  downloadBtn.addEventListener('click', () => void download())

  localized(() => {
    input.setAttribute('aria-label', t('yt.urlAria'))
    input.placeholder = t('yt.placeholder')
    loadBtn.textContent = t('yt.load')
    trackSelect.setAttribute('aria-label', t('yt.track'))
    layoutSelect.setAttribute('aria-label', t('yt.layout'))
    layoutSelect.replaceChildren(...LAYOUTS.map((value) => Object.assign(el('option', { value }, t(`yt.layout.${value}`)), { selected: value === layout })))
    followLabel.lastElementChild!.textContent = t('yt.follow')
    allBtn.textContent = t('yt.viewAll')
    nowBtn.textContent = t('yt.viewNow')
    setIconButton(slowerBtn, 'minus', t('yt.slower'))
    setIconButton(fasterBtn, 'plus', t('yt.faster'))
    renderRate()
    setIconButton(fullscreenBtn, 'focus', t('yt.fullscreen'))
    setIconButton(flipHBtn, 'flipHorizontal', t('yt.flipH'))
    setIconButton(flipVBtn, 'flipVertical', t('yt.flipV'))
    setIconButton(openSubBtn, 'open', t('yt.openSubs'))
    setIconButton(downloadBtn, 'download', t('yt.download'))
    renderStatus()
  })
  renderTracks(null)
  setView(view)
  setLayout(layout)

  const commands = (): Command[] => [
    { id: 'youtube.load', title: t('yt.cmd.load'), run: () => void load() },
    { id: 'youtube.flipH', title: t('yt.cmd.flipH'), run: () => setFlip(!flipH, flipV) },
    { id: 'youtube.flipV', title: t('yt.cmd.flipV'), run: () => setFlip(flipH, !flipV) },
    { id: 'youtube.viewAll', title: t('yt.cmd.viewAll'), run: () => setView('all') },
    { id: 'youtube.viewNow', title: t('yt.cmd.viewNow'), run: () => setView('now') },
    { id: 'youtube.slower', title: t('yt.cmd.slower'), run: () => setRate(stepRate(rate, -1)) },
    { id: 'youtube.faster', title: t('yt.cmd.faster'), run: () => setRate(stepRate(rate, 1)) },
    { id: 'youtube.fullscreen', title: t('yt.cmd.fullscreen'), run: toggleFullscreen },
    ...LAYOUTS.map((value) => ({ id: `youtube.layout.${value}`, title: t('yt.cmd.layout', { name: t(`yt.layout.${value}`) }), run: () => setLayout(value) })),
    { id: 'youtube.openSubs', title: t('yt.cmd.openSubs'), run: () => void openSubtitles() },
    { id: 'youtube.download', title: t('yt.cmd.download'), run: () => void download() },
    { id: 'youtube.copy', title: t('yt.cmd.copy'), run: () => void copy() },
  ]

  const snapshot = () => ({ name, text: toSrt(cues), handle })
  function markSaved(savedName: string, savedHandle: FileHandleLike | null): void {
    name = savedName
    handle = savedHandle
    notify()
  }

  return {
    id: 'youtube',
    get label() {
      return t('tab.youtube')
    },
    kind: KIND,
    element,
    commands,
    open: applyFile,
    snapshot,
    markSaved,
    captureSave: () => captureTextSave(snapshot(), () => documentVersion, markSaved),
    // Nothing here is edited: a loaded transcript is never "unsaved work".
    isDirty: () => false,
    onChange(listener: () => void): void {
      listeners.push(listener)
    },
  }
}
