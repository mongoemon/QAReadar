import { describe, expect, it, vi } from 'vitest'
import {
  buildFeedbackPayload,
  FEEDBACK_MAX,
  githubIssueUrl,
  isHttpsEndpoint,
  sendFeedback,
} from './feedback'

const base = { kind: 'bug', name: ' Mon ', message: ' it broke ', platform: 'Web', version: '1.10.0', website: '' } as const

describe('buildFeedbackPayload', () => {
  it('returns an empty string when the message is blank', () => {
    expect(buildFeedbackPayload({ ...base, message: '   ' })).toBe('')
  })

  it('trims fields and keeps the kind, platform and version', () => {
    const data = JSON.parse(buildFeedbackPayload(base))
    expect(data).toMatchObject({ kind: 'bug', name: 'Mon', message: 'it broke', platform: 'Web', version: '1.10.0', website: '' })
  })

  it('caps the message length', () => {
    const data = JSON.parse(buildFeedbackPayload({ ...base, message: 'x'.repeat(FEEDBACK_MAX + 50) }))
    expect(data.message).toHaveLength(FEEDBACK_MAX)
  })

  it('passes the honeypot value through so the server can drop bots', () => {
    expect(JSON.parse(buildFeedbackPayload({ ...base, website: 'spam' })).website).toBe('spam')
  })
})

describe('isHttpsEndpoint', () => {
  it('accepts only https URLs', () => {
    expect(isHttpsEndpoint('https://script.google.com/macros/s/abc/exec')).toBe(true)
    expect(isHttpsEndpoint('http://example.com')).toBe(false)
    expect(isHttpsEndpoint('javascript:alert(1)')).toBe(false)
    expect(isHttpsEndpoint('')).toBe(false)
    expect(isHttpsEndpoint('not a url')).toBe(false)
  })
})

describe('githubIssueUrl', () => {
  it('prefills title, body and a label for a bug', () => {
    const url = new URL(githubIssueUrl('https://github.com/o/r', { kind: 'bug', message: 'oops', version: '1.0.0', platform: 'Desktop' }))
    expect(url.pathname).toBe('/o/r/issues/new')
    expect(url.searchParams.get('labels')).toBe('bug')
    expect(url.searchParams.get('body')).toContain('oops')
    expect(url.searchParams.get('body')).toContain('QAReadar 1.0.0 (Desktop)')
  })

  it('uses the enhancement label for a suggestion', () => {
    const url = new URL(githubIssueUrl('https://github.com/o/r', { kind: 'idea', message: '', version: '1', platform: 'Web' }))
    expect(url.searchParams.get('labels')).toBe('enhancement')
  })
})

describe('sendFeedback', () => {
  const ok = (body: unknown) => vi.fn().mockResolvedValue({ json: () => Promise.resolve(body) })

  it('POSTs the payload as text/plain (a simple CORS request)', async () => {
    const fetcher = ok({ ok: true })
    await sendFeedback('https://x.test/exec', '{"a":1}', fetcher)
    expect(fetcher).toHaveBeenCalledWith('https://x.test/exec', expect.objectContaining({ method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'text/plain;charset=utf-8' } }))
  })

  it('rejects when the inbox answers not-ok', async () => {
    await expect(sendFeedback('https://x.test/exec', '{}', ok({ ok: false, error: 'busy' }))).rejects.toThrow('busy')
  })

  it('rejects on network errors', async () => {
    await expect(sendFeedback('https://x.test/exec', '{}', vi.fn().mockRejectedValue(new Error('offline')))).rejects.toThrow('offline')
  })

  it('refuses a non-https endpoint without sending anything', async () => {
    const fetcher = ok({ ok: true })
    await expect(sendFeedback('http://x.test', '{}', fetcher)).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })
})
