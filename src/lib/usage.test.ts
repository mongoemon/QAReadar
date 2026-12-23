import { describe, expect, it, vi } from 'vitest'
import { createUsageReporter, isUsageTool, USAGE_TOOLS, type UsageStorage } from './usage'

function memoryStorage(initial: Record<string, string> = {}): UsageStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      if (value === null) data.delete(key)
      else data.set(key, value)
    },
  }
}

const ENDPOINT = 'https://stats.example.workers.dev/e'

function setup(initial: Record<string, string> = {}, endpoint = ENDPOINT) {
  const storage = memoryStorage(initial)
  const fetcher = vi.fn().mockResolvedValue({})
  const reporter = createUsageReporter({ endpoint, version: '1.2.3', platform: 'Web', storage, fetcher, newId: () => 'id-1' })
  return { storage, fetcher, reporter }
}

describe('usage reporter', () => {
  it('sends nothing until the user has opted in', () => {
    const { fetcher, reporter } = setup()
    expect(reporter.consent()).toBe('unset')
    reporter.track('json')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sends nothing after the user declined', () => {
    const { fetcher, reporter } = setup()
    reporter.setConsent('off')
    reporter.track('json')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sends only tool, anonymous id, platform and version once opted in', () => {
    const { fetcher, reporter } = setup()
    reporter.setConsent('on')
    reporter.track('json')
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(ENDPOINT)
    expect(JSON.parse(init.body)).toEqual({ id: 'id-1', tool: 'json', platform: 'Web', version: '1.2.3' })
    expect(init.credentials).toBe('omit')
  })

  it('reports each tool once per session', () => {
    const { fetcher, reporter } = setup()
    reporter.setConsent('on')
    reporter.track('json')
    reporter.track('json')
    reporter.track('pdf')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('reports the tool that was open when the user opts in', () => {
    const { fetcher, reporter } = setup()
    reporter.track('markdown')
    reporter.setConsent('on')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetcher.mock.calls[0][1].body).tool).toBe('markdown')
  })

  it('ignores tool ids it does not know', () => {
    const { fetcher, reporter } = setup()
    reporter.setConsent('on')
    reporter.track('not-a-tool')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('creates the anonymous id only after opt-in, keeps it, and deletes it on opt-out', () => {
    const { storage, reporter } = setup()
    expect(storage.data.has('qareadar:usage-id')).toBe(false)
    reporter.setConsent('on')
    expect(storage.data.get('qareadar:usage-id')).toBe('id-1')
    reporter.setConsent('off')
    expect(storage.data.has('qareadar:usage-id')).toBe(false)
  })

  it('does nothing without an https endpoint', () => {
    for (const endpoint of ['', 'http://insecure.example/e', 'not a url']) {
      const { fetcher, reporter } = setup({}, endpoint)
      expect(reporter.available).toBe(false)
      reporter.setConsent('on')
      reporter.track('json')
      expect(fetcher).not.toHaveBeenCalled()
    }
  })

  it('never lets a failed request break the app', async () => {
    const storage = memoryStorage({ 'qareadar:usage-consent': 'on' })
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'))
    const reporter = createUsageReporter({ endpoint: ENDPOINT, version: '1', platform: 'Desktop', storage, fetcher, newId: () => 'x' })
    expect(() => reporter.track('pdf')).not.toThrow()
    await Promise.resolve()
  })

  it('knows every tool the app has', () => {
    for (const tool of USAGE_TOOLS) expect(isUsageTool(tool)).toBe(true)
    expect(isUsageTool('whatever')).toBe(false)
  })
})
