// The release script writes the new entry into changelog.ts, whatever line endings the checkout has.
import { describe, expect, it } from 'vitest'

const script = '../../scripts/changelog-insert.mjs'
const { insertEntry } = (await import(/* @vite-ignore */ script)) as {
  insertEntry: (source: string, entry: string) => string | null
}

const source = ['export const CHANGELOG: readonly Release[] = [', '  {', "    version: '1.0.0',", '  },', ']', ''].join('\n')
const entry = "  {\n    version: '1.0.1',\n  },\n"
const crlf = (text: string): string => text.replace(/\n/g, '\r\n')

describe('insertEntry', () => {
  it('puts the entry first in the list', () => {
    const out = insertEntry(source, entry)
    expect(out).toContain("= [\n  {\n    version: '1.0.1',\n  },\n  {\n    version: '1.0.0',")
  })

  it('does the same for a CRLF file, without mixing line endings', () => {
    expect(insertEntry(crlf(source), entry)).toBe(crlf(insertEntry(source, entry) ?? ''))
  })

  it('answers null when there is no list to add to', () => {
    expect(insertEntry('export const OTHER = []\n', entry)).toBeNull()
  })
})
