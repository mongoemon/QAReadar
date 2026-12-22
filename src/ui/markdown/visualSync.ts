/**
 * Keeps the Markdown source pane and the editable visual (WYSIWYG) pane in step.
 *
 * Either side may be edited; the other follows after a short pause. Toast UI rewrites markdown
 * when it round-trips (`*` bullets become `-`, spacing is tidied), so we remember what each side
 * looked like at the last sync and only copy across a side that really changed. That keeps typing
 * in the source from being silently reformatted by the visual pane.
 */

export interface TextPane {
  getMarkdown(): string
  /** Must not report the change back as a user edit. */
  setMarkdown(text: string): void
}

export interface VisualSyncOptions {
  source: TextPane
  visual: TextPane
  /** False while the visual pane is not on screen; edits are then picked up by the next reset(). */
  isActive: () => boolean
  delayMs: number
}

export interface VisualSync {
  /** The source text changed (typing, find & replace). */
  sourceChanged(): void
  /** The user edited the visual pane. */
  visualChanged(): void
  /** Start over from the source text now, dropping any pending work (new document, pane shown). */
  reset(): void
  /** Apply pending edits immediately, e.g. before saving or switching documents. */
  flush(): void
}

export function createVisualSync(options: VisualSyncOptions): VisualSync {
  const { source, visual, isActive, delayMs } = options
  let sourceSeen: string | null = null
  let visualSeen: string | null = null
  let pushTimer: number | undefined
  let pullTimer: number | undefined

  /** source -> visual */
  function push(): void {
    pushTimer = undefined
    if (!isActive()) return
    const text = source.getMarkdown()
    if (text === sourceSeen) return
    visual.setMarkdown(text)
    sourceSeen = text
    visualSeen = visual.getMarkdown()
  }

  /** visual -> source */
  function pull(): void {
    pullTimer = undefined
    if (!isActive()) return
    const text = visual.getMarkdown()
    if (text === visualSeen) return
    source.setMarkdown(text)
    visualSeen = text
    sourceSeen = source.getMarkdown()
  }

  return {
    sourceChanged() {
      if (!isActive()) return
      window.clearTimeout(pushTimer)
      pushTimer = window.setTimeout(push, delayMs)
    },
    visualChanged() {
      if (!isActive()) return
      window.clearTimeout(pullTimer)
      pullTimer = window.setTimeout(pull, delayMs)
    },
    reset() {
      window.clearTimeout(pushTimer)
      window.clearTimeout(pullTimer)
      pushTimer = undefined
      pullTimer = undefined
      sourceSeen = null
      visualSeen = null
      push()
    },
    flush() {
      if (pullTimer !== undefined) {
        window.clearTimeout(pullTimer)
        pull()
      }
      if (pushTimer !== undefined) {
        window.clearTimeout(pushTimer)
        push()
      }
    },
  }
}
