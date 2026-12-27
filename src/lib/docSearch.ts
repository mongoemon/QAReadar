import { findMatches, type FindOptions, type Match } from './findReplace'

/** A document as the search sees it: its text must be exactly what offsets will be applied to. */
export interface SearchDoc {
  readonly id: string
  readonly name: string
  readonly text: string
}

export interface DocHit extends Match {
  /** 1-based position of the match start. */
  readonly line: number
  readonly col: number
  /** The matched line split around the match, trimmed to a readable snippet. */
  readonly before: string
  readonly match: string
  readonly after: string
}

export interface DocGroup {
  readonly docId: string
  readonly name: string
  /** Every match in the document (up to the engine's own limit), not only the listed hits. */
  readonly total: number
  readonly hits: readonly DocHit[]
}

export type DocSearchResult =
  | { readonly ok: true; readonly groups: readonly DocGroup[]; readonly total: number; readonly truncated: boolean }
  | { readonly ok: false; readonly error: string }

export const MAX_HITS_PER_DOC = 200
export const MAX_HITS_TOTAL = 1000
const CONTEXT_BEFORE = 30
const CONTEXT_AFTER = 80
const ELLIPSIS = '…'

/** Offsets at which each line starts. */
function lineStarts(text: string): number[] {
  const starts = [0]
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
  return starts
}

/** Index of the line holding `offset` (binary search over the line starts). */
function lineIndexOf(starts: readonly number[], offset: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= offset) low = mid
    else high = mid - 1
  }
  return low
}

function toHit(text: string, starts: readonly number[], match: Match): DocHit {
  const index = lineIndexOf(starts, match.start)
  const lineStart = starts[index]
  const newline = text.indexOf('\n', lineStart)
  const rawEnd = newline === -1 ? text.length : newline
  const lineEnd = rawEnd > lineStart && text[rawEnd - 1] === '\r' ? rawEnd - 1 : rawEnd

  const matchEnd = Math.min(match.end, lineEnd)
  const beforeFrom = Math.max(lineStart, match.start - CONTEXT_BEFORE)
  const afterTo = Math.min(lineEnd, matchEnd + CONTEXT_AFTER)
  const before = text.slice(beforeFrom, match.start)
  const after = text.slice(matchEnd, afterTo)

  return {
    ...match,
    line: index + 1,
    col: match.start - lineStart + 1,
    before: beforeFrom > lineStart ? ELLIPSIS + before : before.replace(/^\s+/, ''),
    match: text.slice(match.start, matchEnd),
    after: afterTo < lineEnd ? after + ELLIPSIS : after,
  }
}

/**
 * Search every document for `query`. Documents without a match are left out. Only the first
 * `MAX_HITS_PER_DOC` hits of a document (and `MAX_HITS_TOTAL` overall) are described in full;
 * the counts stay complete so the caller can say how many were left out.
 */
export function findInDocs(docs: readonly SearchDoc[], query: string, options: FindOptions): DocSearchResult {
  if (query === '') return { ok: true, groups: [], total: 0, truncated: false }

  const groups: DocGroup[] = []
  let total = 0
  let listed = 0
  let truncated = false

  for (const doc of docs) {
    const found = findMatches(doc.text, query, options)
    if (!found.ok) return found
    if (found.matches.length === 0) continue

    const room = Math.max(0, Math.min(MAX_HITS_PER_DOC, MAX_HITS_TOTAL - listed))
    const shown = found.matches.slice(0, room)
    if (shown.length < found.matches.length) truncated = true

    const starts = lineStarts(doc.text)
    groups.push({
      docId: doc.id,
      name: doc.name,
      total: found.matches.length,
      hits: shown.map((match) => toHit(doc.text, starts, match)),
    })
    total += found.matches.length
    listed += shown.length
  }
  return { ok: true, groups, total, truncated }
}
