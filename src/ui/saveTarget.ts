import type { DocSnapshot, FileHandleLike } from '../lib/fileAccess'
import type { SaveTarget } from './types'

export function captureTextSave(
  snapshot: DocSnapshot,
  documentVersion: () => number,
  markSaved: (name: string, handle: FileHandleLike | null, writtenText: string) => void,
): SaveTarget {
  const version = documentVersion()
  return {
    snapshot,
    complete(saved) {
      if (documentVersion() === version) markSaved(saved.name, saved.handle, snapshot.text)
    },
  }
}
