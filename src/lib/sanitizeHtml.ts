// HTML written inside a Markdown document, cleaned with a current DOMPurify. The editor bundles an
// old one and still uses it on a few internal paths, so the CSP in index.html is the backstop.
import DOMPurify from 'dompurify'

/** The editor's own list, plus the frame-like tags it only allowed on request. */
const FORBID_TAGS = ['input', 'script', 'textarea', 'form', 'button', 'select', 'meta', 'style', 'link', 'title', 'object', 'base', 'iframe', 'embed']

export const sanitizeMarkdownHtml = (html: string): string =>
  DOMPurify.sanitize(html, { FORBID_TAGS, ADD_ATTR: ['rel', 'target', 'hreflang', 'type'] })
