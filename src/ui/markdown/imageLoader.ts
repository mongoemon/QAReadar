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

export function applyImagePrefs(img: HTMLImageElement, prefs: ImagePrefs): void {
  const current = img.getAttribute('src')
  if (current === null) return
  if (current !== img.dataset[APPLIED]) img.dataset[ORIGINAL] = current
  const original = img.dataset[ORIGINAL] ?? current
  const next = effectiveSrc(original, prefs)
  img.dataset[APPLIED] = next
  if (current !== next) img.setAttribute('src', next)
  img.classList.toggle('img-skipped', !prefs.load)
}

export interface ImageLoader {
  /** Re-apply to every image already on screen after the preferences changed. */
  update(prefs: ImagePrefs): void
}

export function createImageLoader(roots: readonly HTMLElement[], initial: ImagePrefs): ImageLoader {
  let prefs = initial
  const sweep = (root: ParentNode): void =>
    root.querySelectorAll<HTMLImageElement>('img').forEach((img) => applyImagePrefs(img, prefs))

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && isImg(record.target)) {
        applyImagePrefs(record.target, prefs)
      }
      record.addedNodes.forEach((node) => {
        if (isImg(node)) applyImagePrefs(node, prefs)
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
