import { openTextFile, readHandle, saveTextFile, type FileHandleLike, type FileKind, type OpenedFile } from '../lib/fileAccess'
import { extensionOf, looksBinary, sniffKind } from '../lib/fileKind'
import { t } from '../lib/i18n'
import { makeRecentId } from '../lib/recent'
import { listRecent, saveRecent, type StoredRecent } from '../lib/recentStore'
import { errorMessage, toast } from './toast'
import type { TabController } from './types'

interface FileActionsHost {
  tabs(): readonly TabController[]
  active(): TabController
  activate(tab: TabController): void
}

/** Include convertible extensions in the picker while keeping the tab's own save format. */
const openKindOf = (tab: TabController): FileKind => ({
  ...tab.kind,
  extensions: [...tab.kind.extensions, ...(tab.extraExtensions ?? [])],
})

export function createFileActions(host: FileActionsHost) {
  let recents: StoredRecent[] = []
  const saving = new Set<TabController>()

  async function refreshRecents(): Promise<void> {
    recents = await listRecent()
  }

  async function remember(tab: TabController, name: string, handle: FileHandleLike | null): Promise<void> {
    if (!handle) return
    await saveRecent({ id: makeRecentId(tab.id, name), name, tab: tab.id, openedAt: Date.now() }, handle)
    await refreshRecents()
  }

  function load(tab: TabController, file: OpenedFile): void {
    if (!tab.multiDoc && tab.isDirty() && !window.confirm(t('confirm.replaceTab'))) return
    tab.open(file)
    host.activate(tab)
    void remember(tab, file.name, file.handle)
  }

  function route(file: OpenedFile): void {
    const tabs = host.tabs()
    if (!looksBinary(file.text)) {
      const extension = extensionOf(file.name)
      const kind = tabs.find((tab) => openKindOf(tab).extensions.includes(extension))?.id ?? sniffKind(file.text)
      const tab = tabs.find((tab) => tab.id === kind)
      if (tab) {
        load(tab, file)
        return
      }
    }
    toast(t('msg.unsupported', { name: file.name }), true)
  }

  async function guarded(action: () => Promise<void>): Promise<void> {
    try {
      await action()
    } catch (error) {
      toast(errorMessage(error), true)
    }
  }

  return {
    guarded,
    refreshRecents,
    recents: () => recents,
    open: () => guarded(async () => {
      const file = await openTextFile(host.tabs().map(openKindOf))
      if (file) route(file)
    }),
    openDropped(file: OpenedFile, target: EventTarget | null): void {
      if (!host.active().acceptDrop?.(file, target)) route(file)
    },
    openRecent: (stored: StoredRecent) => guarded(async () => {
      const tab = host.tabs().find((tab) => tab.id === stored.entry.tab)
      if (!tab) return
      const result = await readHandle(stored.handle, true)
      if (result.status === 'denied') toast(t('msg.readDenied'), true)
      else if (result.status === 'missing') toast(t('msg.recentMissing', { name: stored.entry.name }), true)
      else load(tab, result.file)
    }),
    save: (forceNew: boolean) => guarded(async () => {
      const tab = host.active()
      if (saving.has(tab)) return
      saving.add(tab)
      try {
        const target = tab.captureSave?.()
        const snapshot = target?.snapshot ?? tab.snapshot()
        const saved = tab.save ? await tab.save(forceNew) : await saveTextFile(snapshot, tab.kind, forceNew)
        if (!saved) return
        if (target) target.complete(saved)
        else if (!tab.save) {
          const current = tab.snapshot()
          if (current.name === snapshot.name && current.text === snapshot.text && current.handle === snapshot.handle) {
            tab.markSaved(saved.name, saved.handle)
          }
        }
        toast(t('msg.saved', { name: saved.name }))
        void remember(tab, saved.name, saved.handle)
      } finally {
        saving.delete(tab)
      }
    }),
  }
}
