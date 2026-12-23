// What the Markdown tab remembers across reloads: the IndexedDB session, plus localStorage
// drafts as a fallback for unsaved edits.
import { createDocSet, isDocDirty, parseDrafts, type Doc, type DocSet } from '../../lib/docSet'
import { loadSession, mergeRestored, parseSession, saveSession, toSession, type Session } from '../../lib/docSession'
import type { FileHandleLike } from '../../lib/fileAccess'
import { readStored, writeStored } from '../../lib/safeStorage'

const DRAFT_KEY = 'mdreadar:md-drafts'

function readDrafts(): Session | null {
  const raw = readStored(DRAFT_KEY)
  try {
    const parsed = parseSession(JSON.parse(raw ?? 'null'))
    if (parsed) return parsed
  } catch {
    return null
  }
  const docs = parseDrafts(raw).map((draft) => ({ ...draft, savedText: '', handle: null, stamp: null }))
  return docs.length === 0 ? null : { docs, activeIndex: 0 }
}

export interface SessionHost {
  readonly defaultName: string
  makeDoc(name: string, text: string, handle: FileHandleLike | null, savedText?: string): Doc
  getSet(): DocSet
  setSet(set: DocSet): void
  stampOf(id: string): number | undefined
  setStamp(id: string, stamp: number): void
  /** The stored documents are now in the set: show them and check their files. */
  restored(): void
}

export interface MarkdownSession {
  /** The documents to start with, before the stored session has been read. */
  initialSet(): DocSet
  blankDoc(): Doc
  /** Not worth remembering while clean and unlinked (starter, sample, blank new doc). */
  markEphemeral(id: string): void
  isEphemeral(id: string): boolean
  persist(): void
  /** Restore the documents that were open last time — text first, links to disk second. */
  hydrate(): Promise<void>
}

export function createMarkdownSession(host: SessionHost): MarkdownSession {
  const ephemeral = new Set<string>()
  const backup = readDrafts()
  const initialDrafts = new Map<string, Doc>()
  let revision = backup?.revision ?? 0
  /** The stored session is written only after it has been read, so startup never clobbers it. */
  let hydrated = false

  function blankDoc(): Doc {
    const blank = host.makeDoc(host.defaultName, '', null)
    ephemeral.add(blank.id)
    return blank
  }

  function initialSet(): DocSet {
    // First launch starts blank; samples are one click away in the top bar.
    if (!backup) return createDocSet(blankDoc())
    const docs = backup.docs.map((draft) => {
      const doc = host.makeDoc(draft.name, draft.text, null, draft.savedText)
      return draft.id ? { ...doc, id: draft.id } : doc
    })
    docs.forEach((doc) => initialDrafts.set(doc.id, doc))
    return { docs, activeId: docs[backup.activeIndex].id }
  }

  const worthKeeping = (doc: Doc): boolean =>
    doc.handle !== null || isDocDirty(doc) || !ephemeral.has(doc.id)

  function persist(): void {
    // localStorage drafts stay as a synchronous fallback for unsaved edits.
    const set = host.getSet()
    const dirty = set.docs.filter(isDocDirty)
    if (!hydrated && dirty.length === initialDrafts.size && dirty.every((doc) => initialDrafts.get(doc.id)?.text === doc.text)) return
    revision = Math.max(revision + 1, Date.now())
    const drafts = toSession(dirty.map((doc) => ({ ...doc, handle: null })), set.activeId, () => undefined)
    writeStored(DRAFT_KEY, drafts ? JSON.stringify({ ...drafts, revision }) : null)
    if (hydrated) {
      const session = toSession(set.docs.filter(worthKeeping), set.activeId, host.stampOf)
      void saveSession(session && { ...session, revision })
    }
  }

  async function hydrate(): Promise<void> {
    const session = await loadSession()
    hydrated = true
    if (!session) {
      persist()
      return
    }
    revision = Math.max(revision, session.revision ?? 0)
    const backupIsCurrent = (backup?.revision ?? 0) >= (session.revision ?? 0)
    const set = host.getSet()
    const drafts = [...initialDrafts.values()]
    const consumed = new Set<string>()
    const restored = session.docs.map((s) => {
      // Legacy records have no identity. Only attach a draft to a file when its name is unambiguous.
      const byName = drafts.filter((draft) => draft.name === s.name)
      const initial = drafts.find((draft) => draft.id === s.id) ?? (
        (!s.id || !backup?.revision) && byName.length === 1 && session.docs.filter((doc) => doc.name === s.name).length === 1
          ? byName[0] : undefined
      )
      const live = initial && set.docs.find((doc) => doc.id === initial.id)
      if (initial) consumed.add(initial.id)
      const useDraft = live && (backupIsCurrent || live.text !== initial?.text)
      const doc = host.makeDoc(s.name, useDraft ? live.text : s.text, s.handle, s.savedText)
      const restoredDoc = { ...doc, id: live?.id ?? s.id ?? doc.id }
      if (s.stamp !== null) host.setStamp(restoredDoc.id, s.stamp)
      return restoredDoc
    })
    const kept = set.docs.filter((doc) => {
      const initial = initialDrafts.get(doc.id)
      return !consumed.has(doc.id) && worthKeeping(doc) && (backupIsCurrent || !initial || doc.text !== initial.text)
    })
    const merged = mergeRestored(restored, session.activeIndex, kept, set.activeId)
    host.setSet(merged)
    host.restored()
  }

  return {
    initialSet,
    blankDoc,
    markEphemeral: (id) => void ephemeral.add(id),
    isEphemeral: (id) => ephemeral.has(id),
    persist,
    hydrate,
  }
}
