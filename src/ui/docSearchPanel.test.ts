import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchDoc } from '../lib/docSearch'
import type { DocSearchHost } from './docSearchPanel'
import { installDom } from './testDom'

let dom: ReturnType<typeof installDom>

beforeEach(() => {
  vi.resetModules()
  dom = installDom()
  // linkedom has no focus / select on form controls.
  Object.assign(dom.window.HTMLElement.prototype, { focus(): void {}, select(): void {} })
})

const DOCS: SearchDoc[] = [
  { id: 'a', name: 'a.md', text: 'alpha\nneedle one\nneedle two' },
  { id: 'b', name: 'b.md', text: 'nothing here' },
  { id: 'c', name: 'c.md', text: 'a NEEDLE at the end' },
]

async function setup(overrides: Partial<DocSearchHost> = {}) {
  const { setLang } = await import('../lib/i18n')
  setLang('en')
  const { createDocSearchPanel } = await import('./docSearchPanel')
  const docs = vi.fn<() => readonly SearchDoc[]>(() => DOCS)
  const host = {
    docs,
    show: vi.fn((id: string) => DOCS.find((d) => d.id === id)?.text ?? ''),
    select: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  const panel = createDocSearchPanel(host)
  dom.document.body.append(panel.element)
  const input = panel.element.querySelector<HTMLInputElement>('.dsr-input')!
  const search = (query: string): void => {
    input.value = query
    dom.fire(input, 'keydown', { key: 'Enter' })
  }
  const hits = (): HTMLElement[] => [...panel.element.querySelectorAll<HTMLElement>('.dsr-hit')]
  const status = (): string => panel.element.querySelector('.dsr-status')!.textContent ?? ''
  return { panel, host, docs, input, search, hits, status }
}

describe('doc search panel', () => {
  it('starts hidden and toggles open and closed', async () => {
    const { panel, host } = await setup()
    expect(panel.isOpen()).toBe(false)
    panel.toggle()
    expect(panel.isOpen()).toBe(true)
    panel.toggle()
    expect(panel.isOpen()).toBe(false)
    expect(host.onClose).toHaveBeenCalledTimes(1)
  })

  it('lists matches grouped by document with a summary', async () => {
    const { panel, search, status, hits } = await setup()
    panel.open()
    search('needle')
    const names = [...panel.element.querySelectorAll('.dsr-name')].map((n) => n.textContent)
    const counts = [...panel.element.querySelectorAll('.dsr-count')].map((n) => n.textContent)
    expect(names).toEqual(['a.md', 'c.md'])
    expect(counts).toEqual(['2', '1'])
    expect(hits()).toHaveLength(3)
    expect(status()).toBe('3 matches in 2 document(s)')
  })

  it('searches straight away when opened with a seed', async () => {
    const { panel, hits } = await setup()
    panel.open('needle')
    expect(hits()).toHaveLength(3)
  })

  it('shows the line number and the highlighted match in each hit', async () => {
    const { panel, search, hits } = await setup()
    panel.open()
    search('needle')
    const first = hits()[0]
    expect(first.querySelector('.dsr-line')!.textContent).toBe('2')
    expect(first.querySelector('mark')!.textContent).toBe('needle')
  })

  it('says so when nothing matches', async () => {
    const { panel, search, status, hits } = await setup()
    panel.open()
    search('zzz')
    expect(hits()).toHaveLength(0)
    expect(status()).toBe('No matches in any open document')
  })

  it('reports an invalid regular expression instead of results', async () => {
    const { panel, search, status, hits } = await setup()
    panel.open()
    const regexBox = panel.element.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2]
    regexBox.checked = true
    search('(')
    expect(hits()).toHaveLength(0)
    expect(status()).not.toBe('')
    expect(status()).not.toContain('matches')
  })

  it('shows the document and selects the clicked match', async () => {
    const { panel, search, hits, host } = await setup()
    panel.open()
    search('needle')
    dom.fire(hits()[1], 'click')
    expect(host.show).toHaveBeenCalledWith('a')
    expect(host.select).toHaveBeenCalledWith(17, 23)
    expect(hits()[1].classList.contains('current')).toBe(true)
  })

  it('finds the same occurrence again when the document changed since the search', async () => {
    const edited = '>>> alpha\nneedle one\nneedle two'
    const { panel, search, hits, host, docs, status } = await setup({ show: vi.fn(() => edited) })
    panel.open()
    search('needle')
    docs.mockReturnValue([{ id: 'a', name: 'a.md', text: edited }])
    dom.fire(hits()[1], 'click')
    // The second "needle" now starts 4 characters later; the list is rebuilt from the new text.
    expect(host.select).toHaveBeenCalledWith(21, 27)
    expect(status()).toBe('2 matches in 1 document(s)')
  })

  it('collapses and expands a document group', async () => {
    const { panel, search } = await setup()
    panel.open()
    search('needle')
    const head = panel.element.querySelector<HTMLElement>('.dsr-group')!
    const group = panel.element.querySelector<HTMLElement>('.dsr-hits')!
    dom.fire(head, 'click')
    expect(group.hidden).toBe(true)
    expect(head.getAttribute('aria-expanded')).toBe('false')
    dom.fire(head, 'click')
    expect(group.hidden).toBe(false)
  })

  it('closes on Escape and hands focus back', async () => {
    const { panel, input, host } = await setup()
    panel.open()
    dom.fire(input, 'keydown', { key: 'Escape' })
    expect(panel.isOpen()).toBe(false)
    expect(host.onClose).toHaveBeenCalled()
  })
})
