import type { PluginContext, PluginInfo } from '@toast-ui/editor'
import { diagramKind, type DiagramKind } from '../../lib/diagram/kind'
import { createFigure, type Figure } from './figure'

// Draws each diagram fence of a WYSIWYG editor underneath its source. Both are ProseMirror
// decorations, so the document (and the Markdown it saves) is never touched.

interface Block {
  readonly pos: number
  readonly end: number
  readonly kind: DiagramKind
  readonly source: string
}

interface BlockNode {
  readonly type: { readonly name: string }
  readonly attrs: Record<string, unknown>
  readonly textContent: string
  readonly nodeSize: number
}

export function diagramBlocks(doc: { descendants(visit: (node: BlockNode, pos: number) => void): void }): Block[] {
  const blocks: Block[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return
    const kind = diagramKind(node.attrs.language as string | null)
    const source = node.textContent
    if (kind && source.trim() !== '') blocks.push({ pos, end: pos + node.nodeSize, kind, source })
  })
  return blocks
}

export function diagramPlugin({ pmState, pmView }: PluginContext): PluginInfo {
  const { Plugin, TextSelection } = pmState
  const { Decoration, DecorationSet } = pmView
  const figures = new WeakMap<Node, Figure>()

  function widget(block: Block) {
    return Decoration.widget(
      block.end,
      (view, getPos) => {
        const figure = createFigure(block.kind, block.source)
        figures.set(figure.element, figure)
        // A click on the picture puts the caret in its source, which brings the source back.
        figure.element.addEventListener('mousedown', (event) => {
          const end = getPos()
          if ((event.target as Element).closest('button') || end === undefined) return
          event.preventDefault()
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end - 1)))
          view.focus()
        })
        return figure.element
      },
      {
        key: `${block.kind}\n${block.source}`,
        side: -1,
        ignoreSelection: true,
        stopEvent: () => true,
        destroy: (node) => figures.get(node)?.destroy(),
      },
    )
  }

  const plugin = new Plugin({
    props: {
      decorations(state) {
        const { from, to } = state.selection
        const decorations = diagramBlocks(state.doc).flatMap((block) => {
          const editing = from > block.pos && to < block.end
          const name = editing ? 'md-diagram-source md-diagram-editing' : 'md-diagram-source'
          return [Decoration.node(block.pos, block.end, { class: name }), widget(block)]
        })
        return DecorationSet.create(state.doc, decorations)
      },
    },
  })

  return { wysiwygPlugins: [() => plugin] }
}
