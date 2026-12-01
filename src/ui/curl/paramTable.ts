// Editable name / value rows with an on-off switch: query params, headers and body fields.
import type { Param } from '../../lib/curl/request'
import { localized, t, type MessageKey } from '../../lib/i18n'
import { el } from '../dom'
import { iconButton } from '../icons'

export interface ParamTable {
  readonly element: HTMLElement
  /** Show these rows; does not report a change. */
  set(params: readonly Param[]): void
}

const blank: Param = { name: '', value: '', enabled: true }

export function createParamTable(title: MessageKey, onChange: (params: readonly Param[]) => void): ParamTable {
  let rows: readonly Param[] = []
  const heading = el('span', { class: 'curl-heading' })
  const add = iconButton('plus', () => t('curl.addRow', { what: t(title) }), { variant: 'small ghost' })
  const list = el('div', { class: 'curl-rows' })
  const element = el('div', { class: 'curl-table' }, el('div', { class: 'pane-bar' }, heading, add), list)

  const commit = (next: readonly Param[]): void => {
    rows = next
    onChange(rows)
  }

  /** An edited row is re-encoded, so it forgets how it was originally written. */
  const edit = (index: number, patch: Partial<Param>): void =>
    commit(rows.map((row, i) => (i === index ? { name: row.name, value: row.value, enabled: row.enabled, ...patch } : row)))

  function field(index: number, key: 'name' | 'value'): HTMLInputElement {
    const label = `${t(title)} ${index + 1}: ${t(key === 'name' ? 'curl.name' : 'curl.value')}`
    const input = el('input', { class: `curl-input curl-${key}`, type: 'text', spellcheck: 'false', 'aria-label': label })
    input.placeholder = t(key === 'name' ? 'curl.name' : 'curl.value')
    input.value = rows[index][key]
    input.addEventListener('input', () => edit(index, { [key]: input.value }))
    return input
  }

  function row(index: number): HTMLElement {
    const toggle = el('input', { class: 'curl-toggle', type: 'checkbox', 'aria-label': t('curl.enabled') })
    toggle.checked = rows[index].enabled
    // The switch keeps the original spelling: only on / off changes.
    toggle.addEventListener('change', () => commit(rows.map((r, i) => (i === index ? { ...r, enabled: toggle.checked } : r))))
    const remove = iconButton('close', t('curl.removeRow'), { variant: 'small ghost curl-remove' })
    remove.addEventListener('click', () => {
      commit(rows.filter((_, i) => i !== index))
      render()
    })
    return el('div', { class: 'curl-row' }, toggle, field(index, 'name'), field(index, 'value'), remove)
  }

  function render(): void {
    list.replaceChildren(...rows.map((_, index) => row(index)))
  }

  add.addEventListener('click', () => {
    commit([...rows, blank])
    render()
  })
  localized(() => {
    heading.textContent = t(title)
    render()
  })

  return {
    element,
    set(params) {
      rows = params
      render()
    },
  }
}
