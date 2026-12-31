import Editor from '@toast-ui/editor'
import { sanitizeMarkdownHtml } from '../../lib/sanitizeHtml'
import { diagramPlugin } from '../diagram/plugin'
import { el } from '../dom'
import { watchBrokenImages } from './brokenImages'
import type { TextPane } from './visualSync'

export interface VisualPane extends TextPane {
  element: HTMLElement
  /** True for nodes inside this pane, so callers can tell it apart from the main editor's surface. */
  contains(node: Node): boolean
}

/**
 * The right-hand half of the Markdown split view: a WYSIWYG editor whose toolbar and mode switch
 * are hidden by CSS. It replaces Toast UI's read-only preview so the rendered side can be edited.
 */
export function createVisualPane(options: { dark: boolean; onEdit: () => void }): VisualPane {
  const element = el('div', { class: 'md-visual' })
  watchBrokenImages(element)
  // Toast UI reports changes while it is still being constructed, and again for our own setMarkdown.
  let quiet = true
  const editor = new Editor({
    el: element,
    height: '100%',
    initialEditType: 'wysiwyg',
    hideModeSwitch: true,
    usageStatistics: false,
    customHTMLSanitizer: sanitizeMarkdownHtml,
    plugins: [diagramPlugin],
    theme: options.dark ? 'dark' : 'light',
    events: {
      change: () => {
        if (!quiet) options.onEdit()
      },
    },
  })
  quiet = false

  return {
    element,
    getMarkdown: () => editor.getMarkdown(),
    setMarkdown(text: string): void {
      quiet = true
      try {
        editor.setMarkdown(text, false)
      } finally {
        quiet = false
      }
    },
    contains: (node) => element.contains(node),
  }
}
