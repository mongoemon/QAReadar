import { describe, expect, it } from 'vitest'
import { applyImagePrefs } from './imageLoader'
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
