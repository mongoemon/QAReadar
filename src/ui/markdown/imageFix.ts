// Right-click on an image that did not load: take it from a file, a folder or an address instead.
// Nothing is read until the user asks, so opening a document costs the same as before.
import { t } from '../../lib/i18n'
import { bestMatch, findInDirectory, isImageAddress, type DirLike, type OverrideStore } from '../../lib/imageOverride'
import { el } from '../dom'
import type { MenuItem } from '../menu'
import { errorMessage, toast } from '../toast'

export interface ImageFixDeps {
  readonly store: OverrideStore
  readonly activeDocId: () => string
  /** The images on screen, including those of the split view. */
  readonly images: () => readonly HTMLImageElement[]
  /** Re-apply the replacements to what is on screen. */
  readonly refresh: () => void
}

type Find = (src: string) => Promise<File | null>

/** The address as written in the Markdown, whatever the screen is requesting instead. */
const originalOf = (img: HTMLImageElement): string => img.dataset.mdSrc ?? img.getAttribute('src') ?? ''

const loads = (url: string): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = new Image()
    probe.onload = () => resolve(true)
    probe.onerror = () => resolve(false)
    probe.src = url
  })

/** Keep the replacement only when the browser can actually draw it. */
async function use(deps: ImageFixDeps, docId: string, src: string, url: string): Promise<boolean> {
  if (!(await loads(url))) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    return false
  }
  deps.store.set(docId, src, url)
  deps.refresh()
  return true
}

function pickFiles(setup: (input: HTMLInputElement) => void): Promise<File[]> {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file' })
    setup(input)
    input.addEventListener('cancel', () => resolve([]))
    input.addEventListener('change', () => resolve([...(input.files ?? [])]))
    input.click()
  })
}

async function chooseFile(deps: ImageFixDeps, src: string): Promise<void> {
  const docId = deps.activeDocId()
  const [file] = await pickFiles((input) => input.setAttribute('accept', 'image/*'))
  if (!file) return
  if (!(await use(deps, docId, src, URL.createObjectURL(file)))) toast(t('md.img.notImage', { name: file.name }), true)
}

/** A lookup into a folder the user picks, or null when they cancel. */
async function chooseFolder(): Promise<Find | null> {
  const picker = (window as unknown as { showDirectoryPicker?: (o: { mode: 'read' }) => Promise<DirLike> })
    .showDirectoryPicker
  if (picker) {
    try {
      const dir = await picker.call(window, { mode: 'read' })
      return (src) => findInDirectory(dir, src)
    } catch (error) {
      if ((error as Error).name === 'AbortError') return null
      throw error
    }
  }
  const files = await pickFiles((input) => input.setAttribute('webkitdirectory', ''))
  if (files.length === 0) return null
  const listed = files.map((file) => ({ path: file.webkitRelativePath, file }))
  return async (src) => bestMatch(listed, src)?.file ?? null
}

/** One folder answers for every image of the document that is still missing. */
async function fillFromFolder(deps: ImageFixDeps, clicked: string): Promise<void> {
  const docId = deps.activeDocId()
  const missing = deps.images().filter((img) => img.classList.contains('img-broken')).map(originalOf)
  const wanted = [...new Set([clicked, ...missing])]
  const find = await chooseFolder()
  if (!find) return
  let done = 0
  for (const src of wanted) {
    const file = await find(src)
    if (file && (await use(deps, docId, src, URL.createObjectURL(file)))) done += 1
  }
  toast(done === 0 ? t('md.img.notFound') : t('md.img.found', { n: done, total: wanted.length }), done === 0)
}

function askUrl(initial: string): Promise<string | null> {
  return new Promise((resolve) => {
    const input = el('input', {
      class: 'fb-field',
      type: 'text',
      spellcheck: 'false',
      autocomplete: 'off',
      placeholder: 'https://example.com/picture.png',
      'aria-labelledby': 'img-url-title',
    })
    input.value = initial
    const cancel = el('button', { class: 'btn small ghost', type: 'button' }, t('md.img.cancel'))
    const form = el(
      'form',
      { class: 'img-url-form' },
      el('h2', { id: 'img-url-title' }, t('md.img.urlTitle')),
      input,
      el('div', { class: 'fb-actions' }, cancel, el('button', { class: 'btn small', type: 'submit' }, t('md.img.load'))),
    )
    const dialog = el('dialog', { class: 'changelog img-url' }, form)
    let answer: string | null = null
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      answer = input.value.trim()
      dialog.close()
    })
    cancel.addEventListener('click', () => dialog.close())
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(answer)
    })
    document.body.append(dialog)
    dialog.showModal()
    input.select()
  })
}

async function chooseUrl(deps: ImageFixDeps, src: string): Promise<void> {
  const docId = deps.activeDocId()
  const url = await askUrl(isImageAddress(src) ? src : '')
  if (url === null) return
  if (!isImageAddress(url)) toast(t('md.img.badUrl'), true)
  else if (!(await use(deps, docId, src, url))) toast(t('md.img.urlFailed'), true)
}

/** The menu entries for a right-clicked element; empty unless it is a missing or replaced image. */
export function imageMenuItems(deps: ImageFixDeps, target: Element): MenuItem[] {
  if (target.localName !== 'img') return []
  const img = target as HTMLImageElement
  const src = originalOf(img)
  const docId = deps.activeDocId()
  const replaced = deps.store.get(docId, src) !== undefined
  if (src === '' || img.dataset.diagram !== undefined || img.classList.contains('img-skipped')) return []
  if (!replaced && !img.classList.contains('img-broken')) return []

  const run = (action: () => Promise<void>) => (): void => {
    action().catch((error: unknown) => toast(errorMessage(error), true))
  }
  const items: MenuItem[] = [
    { label: t('md.img.pickFile'), run: run(() => chooseFile(deps, src)) },
    { label: t('md.img.pickFolder'), run: run(() => fillFromFolder(deps, src)) },
    { label: t('md.img.enterUrl'), run: run(() => chooseUrl(deps, src)) },
  ]
  if (!replaced) return items
  const reset = (): void => {
    deps.store.delete(docId, src)
    deps.refresh()
  }
  return [...items, { label: t('md.img.reset'), run: reset }]
}
