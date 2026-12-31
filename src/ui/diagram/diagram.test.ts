import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'

vi.mock('./render', () => ({
  renderDiagram: vi.fn(async (kind: string, source: string) => {
    if (source.includes('broken')) throw new Error('bad syntax')
    return `data:image/svg+xml,${kind}`
  }),
}))

const stored = new Map<string, string>()
const dom = parseHTML('<html><body></body></html>')
vi.stubGlobal('document', dom.document)
vi.stubGlobal('DOMParser', dom.DOMParser)
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
})

const { hasDiagrams, inlineDiagrams } = await import('./exportDiagrams')
const { setPlantUmlAllowed } = await import('./consent')
const { diagramBlocks } = await import('./plugin')

const block = (language: string, source: string): string =>
  `<div data-language="${language}"><pre><code data-language="${language}">${source}</code></pre></div>`

describe('inlineDiagrams', () => {
  beforeEach(() => stored.clear())

  it('replaces a diagram fence with its picture and drops the on-screen figure', async () => {
    const html = `<h1>A</h1>${block('mermaid', 'graph TD')}<div class="md-diagram">x</div>`
    const out = await inlineDiagrams(html)
    expect(out).toContain('src="data:image/svg+xml,mermaid"')
    expect(out).not.toContain('md-diagram')
    expect(out).not.toContain('graph TD')
  })

  it('leaves ordinary code and diagrams that fail as source', async () => {
    const html = block('js', 'const a = 1') + block('dot', 'broken')
    expect(hasDiagrams(block('js', 'x'))).toBe(false)
    expect(await inlineDiagrams(html)).toBe(html)
  })

  it('sends PlantUML nowhere until it is allowed', async () => {
    const html = block('plantuml', 'A to B')
    expect(await inlineDiagrams(html)).toBe(html)
    setPlantUmlAllowed(true)
    expect(await inlineDiagrams(html)).toContain('data:image/svg+xml,plantuml')
  })
})

describe('diagramBlocks', () => {
  it('finds non-empty diagram code blocks with their positions', () => {
    const node = (language: string, textContent: string) => ({
      type: { name: 'codeBlock' },
      attrs: { language },
      textContent,
      nodeSize: textContent.length + 2,
    })
    const nodes = [node('js', 'a'), node('mermaid', 'graph'), node('dot', '  ')]
    const doc = { descendants: (visit: (n: (typeof nodes)[number], pos: number) => void) => nodes.forEach((n, i) => visit(n, i * 10)) }
    expect(diagramBlocks(doc)).toEqual([{ pos: 10, end: 17, kind: 'mermaid', source: 'graph' }])
  })
})
