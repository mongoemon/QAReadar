import { diagramKind } from '../../lib/diagram/kind'
import { plantUmlAllowed } from './consent'
import { renderDiagram } from './render'

const CODE = 'pre > code[data-language]'
const WRAPPER = 'div[data-language]'

/** A parsed document is inert: nothing in it loads or runs. */
const parse = (html: string): HTMLElement =>
  new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html').body

/** True when the editor's HTML holds something `inlineDiagrams` would change. */
export function hasDiagrams(html: string): boolean {
  return [...parse(html).querySelectorAll(CODE)].some((code) => diagramKind(code.getAttribute('data-language')))
}

/**
 * The editor's HTML with each diagram fence replaced by its picture, for export, copy and print.
 * A diagram that cannot be drawn (bad syntax, PlantUML not allowed) keeps its source.
 */
export async function inlineDiagrams(html: string): Promise<string> {
  const root = parse(html)
  // On-screen figures are copied along with the editor's DOM.
  root.querySelectorAll('.md-diagram').forEach((node) => node.remove())
  for (const code of root.querySelectorAll(CODE)) {
    const kind = diagramKind(code.getAttribute('data-language'))
    const block = code.closest(WRAPPER) ?? code.parentElement
    if (!kind || !block || (kind === 'plantuml' && !plantUmlAllowed())) continue
    try {
      const img = document.createElement('img')
      img.setAttribute('src', await renderDiagram(kind, code.textContent ?? ''))
      img.setAttribute('alt', kind)
      const paragraph = document.createElement('p')
      paragraph.append(img)
      block.replaceWith(paragraph)
    } catch {
      // The source stays, so nothing is lost from the exported document.
    }
  }
  return root.innerHTML
}
