/**
 * Bug report / suggestion helpers. The only network request this makes is the one the user
 * triggers by pressing Send: a single POST to the feedback inbox (apps-script/Feedback.gs).
 */

export type FeedbackKind = 'bug' | 'idea'
export type FeedbackPlatform = 'Web' | 'Desktop'

export const FEEDBACK_MAX = 2000
export const FEEDBACK_NAME_MAX = 80

export interface FeedbackInput {
  readonly kind: FeedbackKind
  readonly name: string
  readonly message: string
  readonly platform: FeedbackPlatform
  readonly version: string
  /** Honeypot: people never see this field, bots fill it. */
  readonly website: string
}

/** JSON for the inbox, or '' when there is nothing to send. */
export function buildFeedbackPayload(input: FeedbackInput): string {
  const message = input.message.trim().slice(0, FEEDBACK_MAX)
  if (!message) return ''
  return JSON.stringify({
    kind: input.kind,
    name: input.name.trim().slice(0, FEEDBACK_NAME_MAX),
    message,
    platform: input.platform,
    version: input.version,
    website: input.website,
  })
}

export function isHttpsEndpoint(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

export interface IssueDraft {
  readonly kind: FeedbackKind
  readonly message: string
  readonly version: string
  readonly platform: FeedbackPlatform
}

/** A "new issue" page on GitHub with the report already filled in. */
export function githubIssueUrl(repoUrl: string, draft: IssueDraft): string {
  const url = new URL(`${repoUrl.replace(/\/+$/, '')}/issues/new`)
  const body = `${draft.message.trim()}\n\n---\nQAReadar ${draft.version} (${draft.platform})`
  url.searchParams.set('labels', draft.kind === 'bug' ? 'bug' : 'enhancement')
  url.searchParams.set('title', draft.kind === 'bug' ? '[Bug] ' : '[Idea] ')
  url.searchParams.set('body', body)
  return url.toString()
}

type Fetcher = (input: string, init: RequestInit) => Promise<{ json(): Promise<unknown> }>

/** Resolves once the inbox accepted the message; rejects otherwise. */
export async function sendFeedback(endpoint: string, payload: string, fetcher: Fetcher = fetch): Promise<void> {
  if (!isHttpsEndpoint(endpoint)) throw new Error('feedback endpoint must be https')
  // text/plain keeps this a "simple" request (no CORS preflight, which Apps Script cannot answer).
  const res = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: payload })
  const reply = (await res.json()) as { ok?: boolean; error?: string }
  if (!reply.ok) throw new Error(reply.error || 'not accepted')
}
