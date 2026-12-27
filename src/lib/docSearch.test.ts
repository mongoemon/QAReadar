import { describe, expect, it } from 'vitest'
import { findInDocs, MAX_HITS_PER_DOC, MAX_HITS_TOTAL, type SearchDoc } from './docSearch'
import type { FindOptions } from './findReplace'

const PLAIN: FindOptions = { caseSensitive: false, regex: false }
const doc = (id: string, name: string, text: string): SearchDoc => ({ id, name, text })

describe('findInDocs', () => {
  it('returns no groups for an empty query', () => {
    const result = findInDocs([doc('a', 'a.md', 'hello')], '', PLAIN)
    expect(result).toEqual({ ok: true, groups: [], total: 0, truncated: false })
  })

  it('groups hits by document and skips documents without a match', () => {
    const docs = [doc('a', 'a.md', 'one two one'), doc('b', 'b.md', 'nothing'), doc('c', 'c.md', 'One')]
    const result = findInDocs(docs, 'one', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    expect(result.groups.map((g) => [g.docId, g.total])).toEqual([['a', 2], ['c', 1]])
    expect(result.total).toBe(3)
  })

  it('reports 1-based line and column for each hit', () => {
    const result = findInDocs([doc('a', 'a.md', 'first\nsecond target\nthird')], 'target', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    const [hit] = result.groups[0].hits
    expect([hit.line, hit.col, hit.start, hit.end]).toEqual([2, 8, 13, 19])
    expect(hit.match).toBe('target')
  })

  it('splits the matched line into before / match / after', () => {
    const result = findInDocs([doc('a', 'a.md', 'say hello world')], 'hello', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    const [hit] = result.groups[0].hits
    expect([hit.before, hit.match, hit.after]).toEqual(['say ', 'hello', ' world'])
  })

  it('trims long context with an ellipsis and ignores CRLF carriage returns', () => {
    const text = `${'x'.repeat(100)}NEEDLE${'y'.repeat(200)}\r\nnext`
    const result = findInDocs([doc('a', 'a.md', text)], 'needle', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    const [hit] = result.groups[0].hits
    expect(hit.before.startsWith('…')).toBe(true)
    expect(hit.after.endsWith('…')).toBe(true)
    expect(hit.after.includes('\r')).toBe(false)
    expect(hit.match).toBe('NEEDLE')
  })

  it('shows only the first line of a match that spans lines', () => {
    const result = findInDocs([doc('a', 'a.md', 'a\nb')], 'a\\nb', { caseSensitive: true, regex: true })
    if (!result.ok) throw new Error('expected ok')
    const [hit] = result.groups[0].hits
    expect(hit.match).toBe('a')
    expect([hit.start, hit.end]).toEqual([0, 3])
  })

  it('honours case sensitivity, whole word and regex options', () => {
    const docs = [doc('a', 'a.md', 'Cat cat concat')]
    const sensitive = findInDocs(docs, 'cat', { caseSensitive: true, regex: false })
    const word = findInDocs(docs, 'cat', { caseSensitive: false, regex: false, wholeWord: true })
    const regex = findInDocs(docs, 'c.t', { caseSensitive: false, regex: true })
    if (!sensitive.ok || !word.ok || !regex.ok) throw new Error('expected ok')
    expect(sensitive.total).toBe(2)
    expect(word.total).toBe(2)
    expect(regex.total).toBe(3)
  })

  it('returns the error for an invalid regular expression', () => {
    const result = findInDocs([doc('a', 'a.md', 'x')], '(', { caseSensitive: false, regex: true })
    expect(result.ok).toBe(false)
  })

  it('caps the hits listed per document but still counts every match', () => {
    const text = 'x '.repeat(MAX_HITS_PER_DOC + 50)
    const result = findInDocs([doc('a', 'a.md', text)], 'x', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    expect(result.groups[0].hits).toHaveLength(MAX_HITS_PER_DOC)
    expect(result.groups[0].total).toBe(MAX_HITS_PER_DOC + 50)
    expect(result.truncated).toBe(true)
  })

  it('caps the hits listed across all documents', () => {
    const text = 'x '.repeat(MAX_HITS_PER_DOC)
    const docs = Array.from({ length: 10 }, (_, i) => doc(`d${i}`, `d${i}.md`, text))
    const result = findInDocs(docs, 'x', PLAIN)
    if (!result.ok) throw new Error('expected ok')
    const listed = result.groups.reduce((sum, g) => sum + g.hits.length, 0)
    expect(listed).toBe(MAX_HITS_TOTAL)
    expect(result.total).toBe(10 * MAX_HITS_PER_DOC)
    expect(result.truncated).toBe(true)
  })

  it('does not mutate the documents it is given', () => {
    const docs = Object.freeze([Object.freeze(doc('a', 'a.md', 'abc abc'))])
    expect(() => findInDocs(docs, 'abc', PLAIN)).not.toThrow()
  })
})
