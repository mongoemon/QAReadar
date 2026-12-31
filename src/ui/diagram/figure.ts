import type { DiagramKind } from '../../lib/diagram/kind'
import { t } from '../../lib/i18n'
import { el } from '../dom'
import { onPlantUmlConsent, plantUmlAllowed, setPlantUmlAllowed } from './consent'
import { renderDiagram } from './render'

/** Wait for typing to pause before drawing a diagram that is being edited. */
const RENDER_DELAY_MS = 300

export interface Figure {
  readonly element: HTMLElement
  destroy(): void
}

/** `data-state` is what the stylesheet uses to hide the source once the picture is up. */
function setState(element: HTMLElement, state: 'loading' | 'ok' | 'error' | 'consent', ...content: (Node | string)[]): void {
  element.dataset.state = state
  element.replaceChildren(...content)
}

function consentPrompt(element: HTMLElement): void {
  const allow = el('button', { class: 'md-diagram-allow', type: 'button' }, t('md.diagram.allow'))
  allow.addEventListener('click', () => setPlantUmlAllowed(true))
  setState(element, 'consent', el('p', {}, t('md.diagram.consent')), allow)
}

async function draw(element: HTMLElement, kind: DiagramKind, source: string): Promise<void> {
  try {
    const src = await renderDiagram(kind, source)
    // Consent may have been withdrawn while the address was being built.
    if (kind === 'plantuml' && !plantUmlAllowed()) return
    const img = el('img', { alt: t('md.diagram.alt', { kind }), 'data-diagram': kind })
    img.addEventListener('load', () => (element.dataset.state = 'ok'))
    img.addEventListener('error', () => setState(element, 'error', t('md.diagram.failed')))
    img.src = src
    element.replaceChildren(img)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    setState(element, 'error', el('p', {}, t('md.diagram.failed')), el('pre', {}, reason))
  }
}

export function createFigure(kind: DiagramKind, source: string): Figure {
  const element = el('div', { class: 'md-diagram', contenteditable: 'false', 'data-kind': kind })
  let timer: number | undefined
  const show = (): void => {
    window.clearTimeout(timer)
    if (kind === 'plantuml' && !plantUmlAllowed()) return consentPrompt(element)
    setState(element, 'loading', t('md.diagram.loading'))
    timer = window.setTimeout(() => void draw(element, kind, source), RENDER_DELAY_MS)
  }
  const unsubscribe = kind === 'plantuml' ? onPlantUmlConsent(show) : undefined
  show()
  return {
    element,
    destroy() {
      window.clearTimeout(timer)
      unsubscribe?.()
    },
  }
}
