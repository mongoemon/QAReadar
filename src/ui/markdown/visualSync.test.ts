import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVisualSync, type TextPane } from './visualSync'

/** A text-only pane. `normalize` imitates Toast UI rewriting markdown when it round-trips. */
function pane(text: string, normalize: (s: string) => string = (s) => s): TextPane & { text: string; sets: number } {
  const p = {
    text,
    sets: 0,
    getMarkdown: () => p.text,
    setMarkdown(next: string) {
      p.text = normalize(next)
      p.sets++
    },
  }
  return p
}

const DELAY = 100

function setup(opts: { visualNormalize?: (s: string) => string } = {}) {
  const source = pane('# Hello')
  const visual = pane('', opts.visualNormalize)
  let active = true
  const sync = createVisualSync({ source, visual, isActive: () => active, delayMs: DELAY })
  return { source, visual, sync, setActive: (on: boolean) => (active = on) }
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis)
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('createVisualSync', () => {
  it('reset copies the source into the visual pane immediately', () => {
    const { visual, sync } = setup()
    sync.reset()
    expect(visual.text).toBe('# Hello')
  })

  it('mirrors a source edit into the visual pane after the debounce', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    source.text = '# Hello world'
    sync.sourceChanged()
    expect(visual.text).toBe('# Hello')
    vi.advanceTimersByTime(DELAY)
    expect(visual.text).toBe('# Hello world')
  })

  it('mirrors a visual edit into the source pane after the debounce', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    visual.text = '# Hello there'
    sync.visualChanged()
    expect(source.text).toBe('# Hello')
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('# Hello there')
  })

  it('does not echo a visual edit back into the visual pane', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    const setsAfterReset = visual.sets
    visual.text = '# Edited'
    sync.visualChanged()
    vi.advanceTimersByTime(DELAY)
    // The source pane reports its own change as a result of the pull.
    sync.sourceChanged()
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('# Edited')
    expect(visual.sets).toBe(setsAfterReset)
  })

  it('does not rewrite the source when the visual pane normalises its markdown', () => {
    const { source, visual, sync } = setup({ visualNormalize: (s) => s.replace(/^\* /gm, '- ') })
    source.text = '* item'
    sync.reset()
    expect(visual.text).toBe('- item')
    sync.sourceChanged()
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('* item')
  })

  it('carries an edit that returns to an earlier value', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    visual.text = '# Hello!'
    sync.visualChanged()
    vi.advanceTimersByTime(DELAY)
    visual.text = '# Hello'
    sync.visualChanged()
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('# Hello')
  })

  it('flush applies a pending visual edit straight away', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    visual.text = '# Quick'
    sync.visualChanged()
    sync.flush()
    expect(source.text).toBe('# Quick')
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('# Quick')
  })

  it('ignores edits while inactive and catches up on reset', () => {
    const { source, visual, sync, setActive } = setup()
    sync.reset()
    setActive(false)
    source.text = '# Written elsewhere'
    sync.sourceChanged()
    vi.advanceTimersByTime(DELAY)
    expect(visual.text).toBe('# Hello')
    setActive(true)
    sync.reset()
    expect(visual.text).toBe('# Written elsewhere')
  })

  it('reset drops pending work from the previous document', () => {
    const { source, visual, sync } = setup()
    sync.reset()
    visual.text = '# Stale'
    sync.visualChanged()
    source.text = '# Next doc'
    sync.reset()
    vi.advanceTimersByTime(DELAY)
    expect(source.text).toBe('# Next doc')
    expect(visual.text).toBe('# Next doc')
  })
})
