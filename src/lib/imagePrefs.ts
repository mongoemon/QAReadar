// Whether Markdown images are fetched at all, and where relative image paths are looked up.
// Pure helpers: the DOM side lives in ui/markdown/imageLoader.ts.

/** Shown in place of an image that is switched off: it fails to decode, so the alt text is drawn. */
export const SKIPPED_SRC = 'data:,'

export interface ImagePrefs {
  /** False keeps every image from being requested. */
  readonly load: boolean
  /** Prefix for relative image paths (`https://host/img/` or `/assets/`); empty leaves them as written. */
  readonly base: string
}

export const IMAGE_PREFS_DEFAULT: ImagePrefs = { load: true, base: '' }

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** Already points somewhere on its own: a scheme (http:, data:, C:\), a root path or a protocol-relative URL. */
export function isAbsoluteSrc(src: string): boolean {
  return SCHEME.test(src) || src.startsWith('/') || src.startsWith('\\')
}

export function normalizeBase(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

/** The address an image should be requested from, given the base path preference. */
export function resolveImageSrc(src: string, base: string): string {
  const prefix = normalizeBase(base)
  if (prefix === '' || src === '' || isAbsoluteSrc(src)) return src
  if (/^https?:/i.test(prefix)) {
    try {
      return new URL(src, prefix).href
    } catch {
      return src
    }
  }
  return prefix + src.replace(/^\.\//, '')
}

/** What the `img` element should actually load for its Markdown address. */
export function effectiveSrc(src: string, prefs: ImagePrefs): string {
  return prefs.load ? resolveImageSrc(src, prefs.base) : SKIPPED_SRC
}
