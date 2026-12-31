export type DiagramKind = 'mermaid' | 'graphviz' | 'plantuml'

/** Code-fence languages drawn as pictures. */
const KINDS: ReadonlyMap<string, DiagramKind> = new Map([
  ['mermaid', 'mermaid'],
  ['dot', 'graphviz'],
  ['graphviz', 'graphviz'],
  ['plantuml', 'plantuml'],
  ['puml', 'plantuml'],
])

export const diagramKind = (language: string | null | undefined): DiagramKind | null =>
  KINDS.get((language ?? '').trim().toLowerCase()) ?? null
