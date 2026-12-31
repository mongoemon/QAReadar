import { effectiveSrc, type ImagePrefs } from '../../lib/imagePrefs'

// Decides what every rendered `img` actually requests: nothing when images are off, or the
// address under the user's base path. Only the live DOM is touched. The editors keep their own
// document model (and Markdown output) with the original address, so the source never changes.
// The original is kept in `data-md-src`; `data-md-applied` marks the value this module wrote, so
// an attribute change that is not ours (an editor re-rendering the node) is told apart and redone.
const isImg = (node: Node): node is HTMLImageElement => (node as Element).localName === 'img'
const isElement = (node: Node): node is Element => node.nodeType === 1
const ORIGINAL = 'mdSrc'
const APPLIED = 'mdApplied'

/** A replacement the user picked for an address, if any (see imageFix.ts). */
export type ImageOverride = (original: string) => string | undefined

export function applyImagePrefs(img: HTMLImageElement, prefs: ImagePrefs, override?: ImageOverride): void {
  const current = img.getAttribute('src')
  // Diagrams are drawn by the app itself: the image preferences are about the document's images.
  if (current === null || img.dataset.diagram !== undefined) return
  if (current !== img.dataset[APPLIED]) img.dataset[ORIGINAL] = current
  const original = img.dataset[ORIGINAL] ?? current
  const next = (prefs.load ? override?.(original) : undefined) ?? effectiveSrc(original, prefs)
  img.dataset[APPLIED] = next
  if (current !== next) img.setAttribute('src', next)
  img.classList.toggle('img-skipped', !prefs.load)
}

/**
 * The editor's HTML is its live DOM, so it carries the picked replacements. Exported and copied
 * documents get the address as written back: a `blob:` address dies with this page.
 */
export function withoutReplacements(html: string, override: ImageOverride): string {
  if (!html.includes('data-md-src')) return html
  // A parsed document is inert: nothing is requested while it is rewritten.
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll<HTMLImageElement>('img[data-md-src]').forEach((img) => {
    const original = img.dataset[ORIGINAL] ?? ''
    if (override(original) === img.getAttribute('src')) img.setAttribute('src', original)
  })
  return doc.body.innerHTML
}

export interface ImageLoader {
  /** Re-apply to every image already on screen after the preferences changed. */
  update(prefs: ImagePrefs): void
}

export function createImageLoader(
  roots: readonly HTMLElement[],
  initial: ImagePrefs,
  override?: ImageOverride,
): ImageLoader {
  let prefs = initial
  const sweep = (root: ParentNode): void =>
    root.querySelectorAll<HTMLImageElement>('img').forEach((img) => applyImagePrefs(img, prefs, override))

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && isImg(record.target)) {
        applyImagePrefs(record.target, prefs, override)
      }
      record.addedNodes.forEach((node) => {
        if (isImg(node)) applyImagePrefs(node, prefs, override)
        else if (isElement(node)) sweep(node)
      })
    }
  })
  for (const root of roots) {
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] })
    sweep(root)
  }

  return {
    update(next) {
      prefs = next
      roots.forEach(sweep)
    },
  }
}
