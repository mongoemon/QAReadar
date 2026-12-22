// An image the browser cannot load (a local path, a site that refuses hotlinking, a half-typed
// `![alt](`) shows as a tiny broken-image icon that looks like an error. Tag it instead, so CSS
// can draw its alt text as a visible placeholder. The DOM node is left alone: the WYSIWYG editor
// owns it, and the Markdown source is never touched.
const BROKEN_CLASS = 'img-broken'

const isImage = (target: EventTarget | null): target is HTMLImageElement =>
  !!target && (target as Element).localName === 'img'

/** Error and load events do not bubble, so they are caught on the way down. */
export function handleImageEvent(event: Pick<Event, 'type' | 'target'>): void {
  const { target } = event
  if (!isImage(target)) return
  target.classList.toggle(BROKEN_CLASS, event.type === 'error')
}

export function watchBrokenImages(root: HTMLElement): void {
  root.addEventListener('error', handleImageEvent, true)
  root.addEventListener('load', handleImageEvent, true)
}
