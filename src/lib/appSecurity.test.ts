// Guards for what a hostile document must not be able to do (the desktop app can reach any host).
import { describe, expect, it, vi } from 'vitest'
import page from '../../index.html?raw'

const sanitize = vi.hoisted(() => vi.fn((html: string, _config?: unknown) => `clean:${html}`))
vi.mock('dompurify', () => ({ default: { sanitize } }))

const directive = (name: string): string[] => {
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(page)?.[1] ?? ''
  const found = csp.split(';').map((part) => part.trim().split(/\s+/)).find(([key]) => key === name)
  return found?.slice(1) ?? []
}

describe('content security policy', () => {
  it('runs only the app’s own scripts: no inline handlers, no eval, no other hosts', () => {
    expect(directive('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"])
    expect(directive('default-src')).toEqual(["'self'"])
    expect(directive('object-src')).toEqual(["'none'"])
    expect(directive('base-uri')).toEqual(["'self'"])
    expect(directive('form-action')).toEqual(["'none'"])
  })

  it('frames only YouTube\'s privacy-enhanced player besides the app\'s own content', () => {
    expect(directive('frame-src')).toEqual(["'self'", 'data:', 'blob:', 'https://www.youtube-nocookie.com'])
  })

  it('still lets the cURL tab reach any API from the web', () => {
    expect(directive('connect-src')).toContain('*')
  })
})

describe('markdown sanitizer', () => {
  it('uses the current DOMPurify and forbids what the editor forbade', async () => {
    const { sanitizeMarkdownHtml } = await import('./sanitizeHtml')
    expect(sanitizeMarkdownHtml('<b>x</b>')).toBe('clean:<b>x</b>')
    const config = sanitize.mock.calls[0][1] as { FORBID_TAGS: string[]; ADD_ATTR: string[] }
    expect(config.FORBID_TAGS).toEqual(expect.arrayContaining(['script', 'style', 'form', 'iframe', 'object', 'meta', 'base']))
    expect(config.ADD_ATTR).toContain('target')
  })
})
