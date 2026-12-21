// The transcript: one row per cue, the one being spoken highlighted, a click jumps the video there.
import { formatClock, type Cue } from '../../lib/youtube/cues'
import { el } from '../dom'

export interface CueList {
  readonly element: HTMLOListElement
  show(cues: readonly Cue[]): void
  /** Highlight a cue (-1 = none); `follow` also scrolls it into view. */
  highlight(index: number, follow: boolean): void
  /** Scroll the highlighted cue into view (after the list was hidden). */
  reveal(): void
}

export function createCueList(onPick: (cue: Cue) => void): CueList {
  const element = el('ol', { class: 'yt-cues' })
  let rows: HTMLLIElement[] = []
  let current = -1

  element.addEventListener('click', (event) => {
    const row = (event.target as Element).closest('li')
    const index = row ? rows.indexOf(row) : -1
    if (index >= 0) onPick(shown[index])
  })
  let shown: readonly Cue[] = []

  const scrollTo = (row: HTMLElement, behavior: ScrollBehavior): void =>
    element.scrollTo({ top: row.offsetTop - element.clientHeight / 3, behavior })

  return {
    element,
    show(cues: readonly Cue[]): void {
      shown = cues
      current = -1
      rows = cues.map((cue) => {
        const button = el('button', { class: 'yt-cue', type: 'button' }, el('time', { class: 'yt-time' }, formatClock(cue.start)), el('span', { class: 'yt-text' }, cue.text))
        return el('li', {}, button)
      })
      element.replaceChildren(...rows)
      element.scrollTop = 0
    },
    highlight(index: number, follow: boolean): void {
      if (index === current) return
      rows[current]?.classList.remove('is-active')
      rows[current]?.firstElementChild?.removeAttribute('aria-current')
      current = index
      const row = rows[index]
      if (!row) return
      row.classList.add('is-active')
      row.firstElementChild?.setAttribute('aria-current', 'true')
      if (follow) scrollTo(row, 'smooth')
    },
    reveal(): void {
      const row = rows[current]
      if (row) scrollTo(row, 'auto')
    },
  }
}
