import type { DiagramKind } from '../../lib/diagram/kind'
import { plantUmlUrl } from '../../lib/diagram/plantuml'

// Turns diagram source into an image address. Mermaid and Graphviz are drawn here, on the device,
// and become `data:` SVG images: a picture cannot run script or fetch anything. Their libraries are
// large, so they are loaded on first use.

const CACHE_LIMIT = 50
const cache = new Map<string, Promise<string>>()
let mermaidCount = 0

/** Re-serialises the SVG as XML and gives it a fixed size, which an `img` needs to lay it out. */
export function svgDataUrl(svg: string): string {
  const template = document.createElement('template')
  template.innerHTML = svg
  const root = template.content.querySelector('svg')
  if (!root) throw new Error('no SVG produced')
  const [, , width, height] = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  if (width > 0 && height > 0) {
    root.setAttribute('width', String(Math.ceil(width)))
    root.setAttribute('height', String(Math.ceil(height)))
    root.removeAttribute('style')
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`
}

async function renderMermaid(source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'default',
    // SVG text rather than embedded HTML, which does not survive inside an image.
    htmlLabels: false,
    flowchart: { htmlLabels: false },
  })
  mermaidCount += 1
  const { svg } = await mermaid.render(`md-mermaid-${mermaidCount}`, source)
  return svgDataUrl(svg)
}

async function renderGraphviz(source: string): Promise<string> {
  const { instance } = await import('@viz-js/viz')
  const viz = await instance()
  return svgDataUrl(viz.renderString(source, { format: 'svg' }))
}

const RENDERERS: Readonly<Record<DiagramKind, (source: string) => Promise<string>>> = {
  mermaid: renderMermaid,
  graphviz: renderGraphviz,
  plantuml: plantUmlUrl,
}

/** The image address for a diagram. The caller must hold consent before asking for PlantUML. */
export function renderDiagram(kind: DiagramKind, source: string): Promise<string> {
  const key = `${kind}\n${source}`
  const hit = cache.get(key)
  if (hit) return hit
  const result = RENDERERS[kind](source)
  cache.set(key, result)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  result.catch(() => cache.delete(key))
  return result
}
