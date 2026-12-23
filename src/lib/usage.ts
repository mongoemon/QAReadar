/**
 * Opt-in usage statistics: how many people use QAReadar, and which tool they open.
 *
 * Nothing is sent until the user says yes (consent 'on'), and only this is sent, once per tool
 * per session: a random anonymous id, the tool's id, Web/Desktop and the app version.
 * No document text, file names, IP-derived data or anything typed ever leaves the app.
 * Opting out deletes the anonymous id. Backend: analytics-worker/. Promise: docs/PRIVACY.md.
 */
import { isHttpsEndpoint } from './feedback'

export type Consent = 'unset' | 'on' | 'off'
export type UsagePlatform = 'Web' | 'Desktop'

/** Ids of the top-level tools, as in TabController.id; the server accepts the same list. */
export const USAGE_TOOLS = ['markdown', 'text', 'json', 'locator', 'merge', 'pdf', 'curl', 'youtube'] as const
export type UsageTool = (typeof USAGE_TOOLS)[number]

export const isUsageTool = (value: string): value is UsageTool => (USAGE_TOOLS as readonly string[]).includes(value)

const CONSENT_KEY = 'qareadar:usage-consent'
const ID_KEY = 'qareadar:usage-id'

export interface UsageStorage {
  get(key: string): string | null
  set(key: string, value: string | null): void
}

type Fetcher = (input: string, init: RequestInit) => Promise<unknown>

export interface UsageOptions {
  /** Worker URL (analytics-worker/). Empty: the feature is off and never asks. */
  readonly endpoint: string
  readonly version: string
  readonly platform: UsagePlatform
  readonly storage: UsageStorage
  readonly fetcher?: Fetcher
  readonly newId?: () => string
}

export interface UsageReporter {
  /** False when no https endpoint is configured: callers should not show any consent UI. */
  readonly available: boolean
  consent(): Consent
  setConsent(next: 'on' | 'off'): void
  /** Call whenever a tool is shown; sends at most once per tool per session, and only after opt-in. */
  track(tool: string): void
}

export function createUsageReporter(options: UsageOptions): UsageReporter {
  const { endpoint, version, platform, storage } = options
  const fetcher: Fetcher = options.fetcher ?? ((input, init) => fetch(input, init))
  const newId = options.newId ?? (() => crypto.randomUUID())
  const available = isHttpsEndpoint(endpoint)
  const seen = new Set<UsageTool>()
  let current: UsageTool | null = null

  const consent = (): Consent => {
    if (!available) return 'off'
    const stored = storage.get(CONSENT_KEY)
    return stored === 'on' || stored === 'off' ? stored : 'unset'
  }

  const anonymousId = (): string => {
    const existing = storage.get(ID_KEY)
    if (existing) return existing
    const created = newId()
    storage.set(ID_KEY, created)
    return created
  }

  const send = (tool: UsageTool): void => {
    if (seen.has(tool)) return
    seen.add(tool)
    const body = JSON.stringify({ id: anonymousId(), tool, platform, version })
    // Fire and forget: statistics must never slow down or break the app.
    try {
      const request = fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, credentials: 'omit', keepalive: true })
      void Promise.resolve(request).catch(() => undefined)
    } catch {
      // a synchronous failure is dropped for the same reason
    }
  }

  return {
    available,
    consent,
    setConsent(next) {
      if (!available) return
      storage.set(CONSENT_KEY, next)
      if (next === 'off') {
        storage.set(ID_KEY, null)
        seen.clear()
      } else {
        anonymousId()
        if (current) send(current)
      }
    },
    track(tool) {
      if (!isUsageTool(tool)) return
      current = tool
      if (consent() === 'on') send(tool)
    },
  }
}
