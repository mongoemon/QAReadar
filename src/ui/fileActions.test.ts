import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openTextFile, saveTextFile, type SavedFile } from '../lib/fileAccess'
import { createFileActions } from './fileActions'
import { installDom } from './testDom'
import type { TabController } from './types'

vi.mock('../lib/fileAccess', () => ({ openTextFile: vi.fn(), saveTextFile: vi.fn() }))

beforeEach(() => {
  installDom()
  vi.resetAllMocks()
})

function createTab(id: string, extensions: readonly string[] = [id]): TabController {
  const snapshot = { name: `${id}.txt`, text: 'captured text', handle: null }
  return {
    id,
    label: id,
    element: document.createElement('section'),
    kind: { description: id, mime: 'text/plain', extensions },
    open: vi.fn(),
    snapshot: () => snapshot,
    markSaved: vi.fn(),
    isDirty: () => false,
    onChange: vi.fn(),
  }
}

describe('file actions', () => {
  it('commits a pending save to the initiating tab and ignores duplicate saves for that tab', async () => {
    let finish!: (saved: SavedFile) => void
    vi.mocked(saveTextFile).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const tab = createTab('markdown')
    const other = createTab('text')
    const complete = vi.fn()
    tab.captureSave = () => ({ snapshot: tab.snapshot(), complete })
    let active = tab
    const files = createFileActions({ tabs: () => [tab, other], active: () => active, activate: vi.fn() })

    const pending = files.save(false)
    await files.save(true)
    expect(saveTextFile).toHaveBeenCalledExactlyOnceWith(tab.snapshot(), tab.kind, false)
    active = other
    const saved = { name: 'saved.txt', handle: null }
    finish(saved)
    await pending

    expect(complete).toHaveBeenCalledExactlyOnceWith(saved)
    expect(other.markSaved).not.toHaveBeenCalled()
  })

  it('routes a picker file by extension and a dropped file by its contents', async () => {
    const markdown = createTab('markdown', ['md'])
    const json = { ...createTab('json'), extraExtensions: ['jsonl'] }
    const activate = vi.fn()
    const files = createFileActions({ tabs: () => [markdown, json], active: () => markdown, activate })
    const picked = { name: 'records.jsonl', text: '{}\n{}', handle: null }
    vi.mocked(openTextFile).mockResolvedValue(picked)
    await files.open()
    expect(openTextFile).toHaveBeenCalledWith([markdown.kind, { ...json.kind, extensions: ['json', 'jsonl'] }])
    expect(json.open).toHaveBeenCalledWith(picked)
    expect(activate).toHaveBeenLastCalledWith(json)

    const dropped = { name: 'readme.unknown', text: '# Heading', handle: null }
    files.openDropped(dropped, null)
    expect(markdown.open).toHaveBeenCalledWith(dropped)
    expect(activate).toHaveBeenLastCalledWith(markdown)
  })
})
