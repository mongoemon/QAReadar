/// <reference types="node" />
// The desktop app's answer to a folder the system refuses to share (electron/restricted.cjs).
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const { answerRestricted } = createRequire(import.meta.url)('../../electron/restricted.cjs')

interface Options {
  message: string
  detail: string
  buttons: string[]
}

const page = (lang: string) => ({ executeJavaScript: vi.fn(async () => lang) })
const dialogAnswering = (response: number) => ({ showMessageBox: vi.fn(async (..._args: unknown[]) => ({ response })) })
const shown = (dialog: ReturnType<typeof dialogAnswering>): Options => dialog.showMessageBox.mock.calls[0].at(-1) as Options

const run = async (response: number, details: Record<string, unknown> = {}) => {
  const dialog = dialogAnswering(response)
  const callback = vi.fn()
  await answerRestricted(
    { dialog, windowOf: () => null },
    { path: 'C:\\Users\\a\\AppData\\x', isDirectory: true, webContents: page('en'), ...details },
    callback,
  )
  return { dialog, callback }
}

describe('answerRestricted', () => {
  it('names the refused path and reopens the picker when the user wants another', async () => {
    const { dialog, callback } = await run(0)
    expect(shown(dialog).detail).toContain('C:\\Users\\a\\AppData\\x')
    expect(callback).toHaveBeenCalledExactlyOnceWith('tryAgain')
  })

  it('denies when the user cancels, never allows', async () => {
    const { callback } = await run(1)
    expect(callback).toHaveBeenCalledExactlyOnceWith('deny')
  })

  it('speaks the language of the page', async () => {
    const th = await run(1, { webContents: page('th') })
    expect(shown(th.dialog).buttons[1]).toBe('ยกเลิก')
  })

  it('fits saving as much as opening: the event does not say which it was', async () => {
    const file = await run(1, { isDirectory: false })
    expect(`${shown(file.dialog).message} ${shown(file.dialog).detail}`).not.toMatch(/open|copy/i)
  })

  it('still explains, in English, when asking the page its language fails', async () => {
    const broken = { executeJavaScript: vi.fn(async () => Promise.reject(new Error('reloading'))) }
    const { dialog, callback } = await run(0, { webContents: broken })
    expect(shown(dialog).buttons[1]).toBe('Cancel')
    expect(callback).toHaveBeenCalledExactlyOnceWith('tryAgain')
  })

  it('falls back to English when the page cannot be asked', async () => {
    const { dialog } = await run(1, { webContents: null })
    expect(shown(dialog).buttons[1]).toBe('Cancel')
  })

  it('belongs to the window that asked', async () => {
    const dialog = dialogAnswering(1)
    const window = { id: 1 }
    await answerRestricted({ dialog, windowOf: () => window }, { path: 'p', isDirectory: true, webContents: page('en') }, vi.fn())
    expect(dialog.showMessageBox.mock.calls[0][0]).toBe(window)
  })

  it('still answers when the notice cannot be shown', async () => {
    const dialog = { showMessageBox: vi.fn(async () => Promise.reject(new Error('no window'))) }
    const callback = vi.fn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await answerRestricted({ dialog, windowOf: () => null }, { path: 'p', isDirectory: true, webContents: null }, callback)
    expect(callback).toHaveBeenCalledExactlyOnceWith('deny')
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
