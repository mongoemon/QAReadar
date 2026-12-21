// Subtitle cues: reading YouTube's json3 and SRT, writing SRT, and finding what is being said now.
export interface Cue {
  /** Seconds. */
  readonly start: number
  readonly end: number
  readonly text: string
}

const clean = (text: string): string => text.replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()

interface Json3Event {
  readonly tStartMs?: number
  readonly dDurationMs?: number
  readonly segs?: ReadonlyArray<{ readonly utf8?: string }>
}

/** YouTube's `fmt=json3`. Throws when the text is not that format. */
export function parseJson3(text: string): Cue[] {
  const data: unknown = JSON.parse(text)
  const events = (data as { events?: unknown })?.events
  if (!Array.isArray(events)) throw new Error('Not a json3 transcript')
  const cues: Cue[] = []
  for (const event of events as Json3Event[]) {
    if (!Array.isArray(event?.segs) || !Number.isFinite(event.tStartMs)) continue
    const line = clean(event.segs.map((seg) => seg.utf8 ?? '').join(''))
    if (line === '') continue
    const start = (event.tStartMs ?? 0) / 1000
    const duration = Number.isFinite(event.dDurationMs) ? (event.dDurationMs ?? 0) / 1000 : 0
    cues.push({ start, end: start + duration, text: line })
  }
  return cues.sort((a, b) => a.start - b.start)
}

const SRT_TIME = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/

const seconds = (h: string, m: string, s: string, ms: string): number =>
  Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000

/** SRT, and WebVTT with its header and cue settings left out. */
export function parseSrt(text: string): Cue[] {
  const cues: Cue[] = []
  for (const block of text.replace(/^﻿/, '').split(/\r?\n\r?\n+/)) {
    const lines = block.split(/\r?\n/)
    const at = lines.findIndex((line) => SRT_TIME.test(line))
    if (at < 0) continue
    const m = SRT_TIME.exec(lines[at]) as RegExpExecArray
    const line = clean(lines.slice(at + 1).join('\n').replace(/<[^>]+>/g, ''))
    if (line !== '') cues.push({ start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]), text: line })
  }
  return cues.sort((a, b) => a.start - b.start)
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

export function formatSrtTime(totalSeconds: number): string {
  const ms = Math.round(Math.max(0, totalSeconds) * 1000)
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

export const toSrt = (cues: readonly Cue[]): string =>
  cues.map((cue, i) => `${i + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}\n`).join('\n')

/** 1:05 or 1:02:05, for the list. */
export function formatClock(totalSeconds: number): string {
  const s = Math.floor(Math.max(0, totalSeconds))
  const h = Math.floor(s / 3600)
  return h > 0 ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/**
 * Index of the cue being spoken at `time`, or -1 before the first one and in a gap.
 * Cues are sorted by start; auto-generated captions overlap, and there the newest one wins.
 */
export function activeCueIndex(cues: readonly Cue[], time: number): number {
  let low = 0
  let high = cues.length - 1
  let found = -1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (cues[mid].start <= time) {
      found = mid
      low = mid + 1
    } else high = mid - 1
  }
  return found >= 0 && time < cues[found].end ? found : -1
}
