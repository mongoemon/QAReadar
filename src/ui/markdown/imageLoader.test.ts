import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { applyImagePrefs, withoutReplacements } from './imageLoader'
import { SKIPPED_SRC } from '../../lib/imagePrefs'
import { installDom } from '../testDom'

describe('applyImagePrefs', () => {
  installDom()
  const img = (src: string): HTMLImageElement => {
    const el = document.createElement('img')
    el.setAttribute('src', src)
    return el
  }

  it('blocks the request when images are off, and restores it when on again', () => {
    const el = img('https://a.test/x.png')
    applyImagePrefs(el, { load: false, base: '' })
    expect(el.getAttribute('src')).toBe(SKIPPED_SRC)
    expect(el.classList.contains('img-skipped')).toBe(true)
    applyImagePrefs(el, { load: true, base: '' })
    expect(el.getAttribute('src')).toBe('https://a.test/x.png')
    expect(el.classList.contains('img-skipped')).toBe(false)
  })

  it('applies the base path, and re-bases from the original when it changes', () => {
    const el = img('pics/x.png')
    applyImagePrefs(el, { load: true, base: 'https://s.test/a/' })
    expect(el.getAttribute('src')).toBe('https://s.test/a/pics/x.png')
    applyImagePrefs(el, { load: true, base: '/b' })
    expect(el.getAttribute('src')).toBe('/b/pics/x.png')
  })

  it('shows the replacement picked for an address, never while images are off', () => {
    const el = img('pics/x.png')
    const pick = (src: string): string | undefined => (src === 'pics/x.png' ? 'blob:1' : undefined)
    applyImagePrefs(el, { load: true, base: '/b' }, pick)
    expect(el.getAttribute('src')).toBe('blob:1')
    applyImagePrefs(el, { load: false, base: '/b' }, pick)
    expect(el.getAttribute('src')).toBe(SKIPPED_SRC)
    applyImagePrefs(el, { load: true, base: '' })
    expect(el.getAttribute('src')).toBe('pics/x.png')
  })

  it('treats an address the editor wrote itself as the new original', () => {
    const el = img('one.png')
    applyImagePrefs(el, { load: true, base: '/b' })
    el.setAttribute('src', 'two.png')
    applyImagePrefs(el, { load: true, base: '/b' })
    expect(el.getAttribute('src')).toBe('/b/two.png')
  })
})

describe('withoutReplacements', () => {
  // linkedom parses a whole page, where a browser also accepts a bare fragment: wrap it as one.
  beforeEach(() => {
    vi.stubGlobal(
      'DOMParser',
      class {
        parseFromString(html: string): Document {
          return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document
        }
      },
    )
  })

  const pick = (src: string): string | undefined => (src === 'pics/x.png' ? 'blob:1' : undefined)
  const sources = (html: string): (string | null)[] =>
    [...parseHTML(`<html><body>${html}</body></html>`).document.querySelectorAll('img')].map((img) => img.getAttribute('src'))

  it('writes the address back over a picked replacement, keeping the rest of the document', () => {
    const out = withoutReplacements('<h1>T</h1><p><img src="blob:1" data-md-src="pics/x.png" alt="x"></p>', pick)
    expect(sources(out)).toEqual(['pics/x.png'])
    expect(out).toContain('<h1>T</h1>')
    expect(out).toContain('alt="x"')
    expect(out).not.toContain('blob:')
  })

  it('leaves images that only carry the base path or have no replacement', () => {
    const html =
      '<img src="/b/y.png" data-md-src="y.png"><img src="blob:1" data-md-src="pics/x.png"><img src="blob:own">'
    expect(sources(withoutReplacements(html, pick))).toEqual(['/b/y.png', 'pics/x.png', 'blob:own'])
  })

  it('returns a document without tracked images untouched', () => {
    const html = '<p>no <b>images</p>'
    expect(withoutReplacements(html, pick)).toBe(html)
  })
})
