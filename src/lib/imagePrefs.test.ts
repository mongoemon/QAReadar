import { describe, expect, it } from 'vitest'
import { SKIPPED_SRC, effectiveSrc, isAbsoluteSrc, normalizeBase, resolveImageSrc } from './imagePrefs'

describe('normalizeBase', () => {
  it('adds the trailing slash and trims spaces', () => {
    expect(normalizeBase('  https://a.com/img ')).toBe('https://a.com/img/')
  })
  it('keeps an empty base empty', () => {
    expect(normalizeBase('   ')).toBe('')
  })
})

describe('isAbsoluteSrc', () => {
  it.each(['https://a.com/x.png', 'data:image/png;base64,AAA', 'C:\\pics\\x.png', '/x.png', '//cdn/x.png'])(
    '%s is absolute',
    (src) => expect(isAbsoluteSrc(src)).toBe(true),
  )
  it.each(['x.png', './x.png', '../x.png', 'img/x.png'])('%s is relative', (src) =>
    expect(isAbsoluteSrc(src)).toBe(false),
  )
})

describe('resolveImageSrc', () => {
  it('prefixes a relative path with a web base', () => {
    expect(resolveImageSrc('a/b.png', 'https://site.test/img')).toBe('https://site.test/img/a/b.png')
  })
  it('understands ./ and ../ against a web base', () => {
    expect(resolveImageSrc('./b.png', 'https://site.test/img/')).toBe('https://site.test/img/b.png')
    expect(resolveImageSrc('../b.png', 'https://site.test/img/')).toBe('https://site.test/b.png')
  })
  it('prefixes a site-relative base as plain text', () => {
    expect(resolveImageSrc('./b.png', '/assets')).toBe('/assets/b.png')
  })
  it('leaves absolute addresses alone', () => {
    expect(resolveImageSrc('https://o.test/x.png', 'https://site.test/img/')).toBe('https://o.test/x.png')
    expect(resolveImageSrc('/x.png', 'https://site.test/img/')).toBe('/x.png')
  })
  it('does nothing without a base', () => {
    expect(resolveImageSrc('x.png', '')).toBe('x.png')
  })
})

describe('effectiveSrc', () => {
  it('blocks the request when loading is off', () => {
    expect(effectiveSrc('https://a.com/x.png', { load: false, base: '' })).toBe(SKIPPED_SRC)
  })
  it('resolves the path when loading is on', () => {
    expect(effectiveSrc('x.png', { load: true, base: '/a' })).toBe('/a/x.png')
  })
})
