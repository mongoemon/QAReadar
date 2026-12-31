// Privacy guard: backs the claims in docs/PRIVACY.md. QAReadar has no telemetry, no analytics and no
// accounts. If one of these tests fails, a change would break that promise: fix the change, or
// update docs/PRIVACY.md on purpose.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

const rel = (file: string): string => relative(ROOT, file).replaceAll('\\', '/')
const read = (file: string): string => readFileSync(file, 'utf8')

const sourceFiles = walk(join(ROOT, 'src')).filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
const shellFiles = walk(join(ROOT, 'electron')).filter((f) => /\.cjs$/.test(f))
const allCode = [...sourceFiles, ...shellFiles].map((file) => ({ file: rel(file), text: read(file) }))

const matches = (pattern: RegExp): string[] => allCode.filter(({ text }) => pattern.test(text)).map(({ file }) => file)

describe('privacy guard', () => {
  it('has no analytics, crash-reporting or tracking vendor in the app code', () => {
    const vendors = /google-analytics|googletagmanager|gtag\(|sentry|mixpanel|segment\.io|posthog|amplitude|hotjar|datadog|bugsnag|fullstory|clarity\.ms/i
    expect(matches(vendors)).toEqual([])
  })

  it('opens no background channels (beacon, socket, event stream, XHR)', () => {
    expect(matches(/sendBeacon|new WebSocket|new EventSource|XMLHttpRequest/)).toEqual([])
  })

  it('has no auto-updater or crash reporter in the desktop shell', () => {
    expect(matches(/autoUpdater|electron-updater|crashReporter/)).toEqual([])
  })

  it('sets usageStatistics: false on every Toast UI editor (its default pings google-analytics)', () => {
    const count = (pattern: RegExp): number => allCode.reduce((sum, { text }) => sum + (text.match(pattern) ?? []).length, 0)
    const created = count(/new Editor\(/g)
    expect(created).toBeGreaterThan(0)
    expect(count(/usageStatistics:\s*false/g)).toBe(created)
  })

  it('calls fetch only from the known, user-triggered places', () => {
    // cURL tab (user presses Send), PDF export (reads a data: URI, no network) and the opt-in
    // usage statistics (usage.ts, see the two tests below).
    expect(matches(/\bfetch\(/).sort()).toEqual(['src/lib/curl/send.ts', 'src/lib/usage.ts', 'src/ui/pdfExportActions.ts'])
    // Feedback: default fetcher, used only when the user presses Send.
    expect(matches(/fetcher:\s*Fetcher\s*=\s*fetch/)).toEqual(['src/lib/feedback.ts'])
  })

  it('sends no feedback while no inbox is configured', () => {
    expect(read(join(ROOT, 'src/main.ts'))).toMatch(/endpoint:\s*''/)
  })

  it('sends usage statistics only after opt-in, and only the documented fields', () => {
    const usage = read(join(ROOT, 'src/lib/usage.ts'))
    // track() reaches send() only behind the consent check.
    expect(usage).toMatch(/if \(consent\(\) === 'on'\) send\(tool\)/)
    // The one payload: anonymous id, tool id, platform, version. Adding a field must be deliberate.
    expect(usage.match(/JSON\.stringify\(\{([^}]*)\}\)/)?.[1].replace(/\s/g, '')).toBe('id:anonymousId(),tool,platform,version')
    // Only the tool-switch code feeds it; nothing reads documents or file names for statistics.
    expect(matches(/usage\.track\(/)).toEqual(['src/main.ts'])
    expect(usage).not.toMatch(/snapshot|fileName|\.name\b|document\.|location\./)
  })

  it('asks for statistics consent only through the opt-in banner and the dialog switch', () => {
    expect(matches(/setConsent\(/).sort()).toEqual(['src/lib/usage.ts', 'src/ui/usageConsent.ts'])
  })

  it('talks to YouTube only from the YouTube transcript module', () => {
    expect(matches(/youtube\.com\/youtubei|youtube\.com\/api/)).toEqual(['src/lib/youtube/transcript.ts'])
  })

  it('addresses the PlantUML server only from its module, and draws it only after consent', () => {
    expect(matches(/plantuml\.com\/plantuml/)).toEqual(['src/lib/diagram/plantuml.ts'])
    expect(read(join(ROOT, 'src/ui/diagram/figure.ts'))).toMatch(/kind === 'plantuml' && !plantUmlAllowed\(\)\) return consentPrompt/)
    expect(read(join(ROOT, 'src/ui/diagram/exportDiagrams.ts'))).toMatch(/kind === 'plantuml' && !plantUmlAllowed\(\)/)
  })

  it('never uses cookies', () => {
    expect(matches(/document\.cookie/)).toEqual([])
  })

  it('runs the desktop renderer sandboxed with no Node access', () => {
    const main = read(join(ROOT, 'electron/main.cjs'))
    expect(main).toMatch(/contextIsolation:\s*true/)
    expect(main).toMatch(/nodeIntegration:\s*false/)
    expect(main).toMatch(/sandbox:\s*true/)
  })
})
