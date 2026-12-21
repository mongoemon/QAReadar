import { findMatches, type FindOptions } from '../lib/findReplace'

const HIGHLIGHT_NAME = 'find-hit'

interface Segment {
  node: Text
  start: number
}

interface HighlightRegistry {
  set(name: string, value: unknown): void
  delete(name: string): void
}

function highlights(): HighlightRegistry | undefined {
  return (CSS as unknown as { highlights?: HighlightRegistry }).highlights
}

function collectText(root: HTMLElement): { text: string; segments: Segment[] } {
  const segments: Segment[] = []
  let text = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    segments.push({ node: node as Text, start: text.length })
    text += node.nodeValue ?? ''
  }
  return { text, segments }
}

function locate(segments: readonly Segment[], offset: number, isEnd: boolean): { node: Text; offset: number } | null {
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i]
    const inside = isEnd ? offset > seg.start : offset >= seg.start
    if (inside) return { node: seg.node, offset: Math.min(offset - seg.start, seg.node.length) }
  }
  return null
}

/**
 * Finds the next/previous hit in the rendered (WYSIWYG) document and highlights it.
 * `window.find` cannot be used: it matches the text typed into the find box itself.
 */
export function createViewFinder(getRoot: () => HTMLElement | null): {
  find(query: string, options: FindOptions, backwards: boolean): boolean
  clear(): void
} {
  let lastKey = ''
  let current = -1

  function clear(): void {
    highlights()?.delete(HIGHLIGHT_NAME)
    lastKey = ''
    current = -1
  }

  function find(query: string, options: FindOptions, backwards: boolean): boolean {
    const root = getRoot()
    if (!root) return false
    const { text, segments } = collectText(root)
    const result = findMatches(text, query, options)
    if (!result.ok || result.matches.length === 0) {
      clear()
      return false
    }
    const key = JSON.stringify([query, options])
    const count = result.matches.length
    if (key !== lastKey) current = backwards ? count : -1
    lastKey = key
    current = (current + (backwards ? -1 : 1) + count) % count

    const hit = result.matches[current]
    const from = locate(segments, hit.start, false)
    const to = locate(segments, hit.end, true)
    if (!from || !to) return false
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)

    const registry = highlights()
    const HighlightCtor = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
    if (registry && HighlightCtor) registry.set(HIGHLIGHT_NAME, new HighlightCtor(range))
    from.node.parentElement?.scrollIntoView({ block: 'center' })
    return true
  }

  return { find, clear }
}
