// The request split into editable parts: method, URL, params, headers, body and options.
import { splitUrl, type BodyType, type CurlRequest } from '../../lib/curl/request'
import { localized, t } from '../../lib/i18n'
import { el } from '../dom'
import { createParamTable } from './paramTable'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
const BODY_TYPES: readonly BodyType[] = ['none', 'text', 'urlencoded', 'form']

export interface RequestEditor {
  readonly element: HTMLFieldSetElement
  /** Fill the fields from a request; does not report a change. */
  show(request: CurlRequest): void
}

function checkbox() {
  const box = el('input', { type: 'checkbox' })
  const label = el('span')
  return { box, label, element: el('label', { class: 'curl-option' }, box, label) }
}

/** `onEdit` applies the change and returns the request as it now stands. */
export function createRequestEditor(onEdit: (patch: Partial<CurlRequest>) => CurlRequest): RequestEditor {
  const method = el('select', { class: 'json-select curl-method' })
  const url = el('input', { class: 'curl-input curl-url', type: 'text', spellcheck: 'false' })
  const query = createParamTable('curl.query', (params) => edit({ query: params }))
  const headers = createParamTable('curl.headers', (params) => edit({ headers: params }))
  const fields = createParamTable('curl.fields', (params) => edit({ fields: params }))
  const bodyHeading = el('span', { class: 'curl-heading' })
  const bodyType = el('select', { class: 'json-select curl-body-type' })
  bodyType.append(...BODY_TYPES.map((type) => el('option', { value: type })))
  const body = el('textarea', { class: 'json-input curl-body', spellcheck: 'false' })
  const follow = checkbox()
  const insecure = checkbox()

  const element = el(
    'fieldset',
    { class: 'curl-editor' },
    el('div', { class: 'pane-bar' }, method, url),
    query.element,
    headers.element,
    el('div', { class: 'curl-table' }, el('div', { class: 'pane-bar' }, bodyHeading, bodyType), body, fields.element),
    el('div', { class: 'pane-bar curl-options' }, follow.element, insecure.element),
  )

  let current: CurlRequest | null = null

  function setMethod(value: string): void {
    // `-X` accepts any word; keep an unusual one selectable.
    const all = METHODS.includes(value) ? METHODS : [...METHODS, value]
    method.replaceChildren(...all.map((m) => el('option', { value: m }, m)))
    method.value = value
  }

  function showBody(request: CurlRequest): void {
    body.hidden = request.bodyType !== 'text'
    fields.element.hidden = request.bodyType !== 'urlencoded' && request.bodyType !== 'form'
  }

  function edit(patch: Partial<CurlRequest>): void {
    current = onEdit(patch)
    showBody(current)
  }

  method.addEventListener('change', () => edit({ method: method.value }))
  url.addEventListener('input', () => edit({ url: url.value }))
  // A query typed or pasted into the address box moves into the table once the box is left.
  url.addEventListener('change', () => {
    const typed = splitUrl(url.value)
    const params = [...(current?.query ?? []), ...typed.query]
    edit({ url: typed.url, query: params })
    url.value = typed.url
    query.set(params)
  })
  bodyType.addEventListener('change', () => {
    const next = bodyType.value as BodyType
    const wasGet = current?.method === 'GET'
    edit({ bodyType: next, ...(next !== 'none' && wasGet ? { method: 'POST' } : {}) })
    if (current) setMethod(current.method)
  })
  body.addEventListener('input', () => edit({ body: body.value }))
  follow.box.addEventListener('change', () => edit({ followRedirects: follow.box.checked }))
  insecure.box.addEventListener('change', () => edit({ insecure: insecure.box.checked }))

  localized(() => {
    method.setAttribute('aria-label', t('curl.method'))
    url.setAttribute('aria-label', 'URL')
    url.placeholder = 'https://api.example.com/items'
    bodyHeading.textContent = t('curl.body')
    bodyType.setAttribute('aria-label', t('curl.bodyType'))
    for (const [index, option] of [...bodyType.querySelectorAll('option')].entries()) {
      option.textContent = t(`curl.bodyType.${BODY_TYPES[index]}`)
    }
    body.setAttribute('aria-label', t('curl.body'))
    follow.label.textContent = t('curl.follow')
    insecure.label.textContent = t('curl.insecure')
  })

  return {
    element,
    show(request) {
      current = request
      setMethod(request.method)
      url.value = request.url
      query.set(request.query)
      headers.set(request.headers)
      fields.set(request.fields)
      bodyType.value = request.bodyType
      body.value = request.body
      follow.box.checked = request.followRedirects
      insecure.box.checked = request.insecure
      showBody(request)
    },
  }
}
