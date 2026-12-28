import { t } from './i18n'

export interface FileKind {
  readonly description: string
  readonly mime: string
  readonly extensions: readonly string[]
}

export interface WritableLike {
  write(data: string | Uint8Array): Promise<void>
  close(): Promise<void>
}

export interface FileHandleLike {
  readonly name: string
  getFile(): Promise<File>
  createWritable(): Promise<WritableLike>
}

export interface OpenedFile {
  readonly name: string
  readonly text: string
  readonly handle: FileHandleLike | null
  /** File's lastModified at read time; lets a tab detect edits made outside the app. */
  readonly lastModified?: number
  /** Raw bytes, set for binary formats a tab opens itself (PDF); `text` is then empty. */
  readonly bytes?: Uint8Array
  /** Built-in sample document: not worth remembering across reloads. */
  readonly sample?: boolean
}

export interface DocSnapshot {
  readonly name: string
  readonly text: string
  readonly handle: FileHandleLike | null
}

export interface SavedFile {
  readonly name: string
  readonly handle: FileHandleLike | null
}

interface PickerType {
  description: string
  accept: Record<string, string[]>
}

interface PickerApi {
  showOpenFilePicker(options: {
    types: PickerType[]
    multiple: boolean
  }): Promise<FileHandleLike[]>
  showSaveFilePicker(options: {
    suggestedName: string
    types: PickerType[]
  }): Promise<FileHandleLike>
}

export const MAX_FILE_BYTES = 20 * 1024 * 1024

const picker = (): Partial<PickerApi> => window as unknown as Partial<PickerApi>

const isAbort = (e: unknown): boolean =>
  e instanceof DOMException && e.name === 'AbortError'

const pickerTypes = (kinds: readonly FileKind[]): PickerType[] =>
  kinds.map((kind) => ({
    description: kind.description,
    accept: { [kind.mime]: kind.extensions.map((ext) => `.${ext}`) },
  }))

/** Extensions read as bytes instead of text. */
const BINARY_EXTENSIONS: ReadonlySet<string> = new Set(['pdf'])

export async function readFile(
  file: File,
  handle: FileHandleLike | null,
): Promise<OpenedFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(
      t('msg.tooLarge', { size: (file.size / 1048576).toFixed(1), max: MAX_FILE_BYTES / 1048576 }),
    )
  }
  if (BINARY_EXTENSIONS.has(file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase())) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    return { name: file.name, text: '', bytes, handle, lastModified: file.lastModified }
  }
  return { name: file.name, text: await file.text(), handle, lastModified: file.lastModified }
}

interface PermissionHandle extends FileHandleLike {
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>
}

/**
 * Read permission for a stored handle. Browsers reset it after a reload; asking again
 * (`prompt: true`) is only allowed from a user gesture, so background checks pass false.
 */
export async function hasReadPermission(handle: FileHandleLike, prompt: boolean): Promise<boolean> {
  const h = handle as PermissionHandle
  if (!h.queryPermission) return true
  try {
    if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true
    return prompt && (await h.requestPermission?.({ mode: 'read' })) === 'granted'
  } catch {
    return false
  }
}

export type HandleRead =
  | { readonly status: 'ok'; readonly file: OpenedFile }
  | { readonly status: 'missing' }
  | { readonly status: 'denied' }

/** Moved, renamed or deleted files surface as NotFoundError from getFile(). */
export const isMissingFileError = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'NotFoundError'

/** Re-read a file through its handle without ever throwing for the "file is gone" case. */
export async function readHandle(handle: FileHandleLike, prompt: boolean): Promise<HandleRead> {
  if (!(await hasReadPermission(handle, prompt))) return { status: 'denied' }
  try {
    return { status: 'ok', file: await readFile(await handle.getFile(), handle) }
  } catch (e) {
    if (isMissingFileError(e)) return { status: 'missing' }
    throw e
  }
}

/** Cheap existence/modification probe for background checks (no text read). */
export async function statHandle(handle: FileHandleLike): Promise<number | 'missing' | 'unknown'> {
  if (!(await hasReadPermission(handle, false))) return 'unknown'
  try {
    return (await handle.getFile()).lastModified
  } catch (e) {
    return isMissingFileError(e) ? 'missing' : 'unknown'
  }
}

function openWithInput(kinds: readonly FileKind[]): Promise<OpenedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = kinds.flatMap((kind) => kind.extensions.map((ext) => `.${ext}`)).join(',')
    input.addEventListener('cancel', () => resolve(null))
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) {
        resolve(null)
        return
      }
      readFile(file, null).then(resolve, reject)
    })
    input.click()
  })
}

export async function openTextFile(kinds: readonly FileKind[]): Promise<OpenedFile | null> {
  const api = picker()
  if (!api.showOpenFilePicker) return openWithInput(kinds)
  try {
    const [handle] = await api.showOpenFilePicker({
      types: pickerTypes(kinds),
      multiple: false,
    })
    if (!handle) return null
    return await readFile(await handle.getFile(), handle)
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}

export interface OpenedFolder {
  readonly name: string
  readonly files: readonly OpenedFile[]
  /** Files with a matching extension that could not be read (too large, unreadable). */
  readonly skipped: number
}

/** Upper bound on files read from one folder, so a huge directory cannot freeze the page. */
export const MAX_FOLDER_FILES = 100

interface DirectoryHandleLike {
  readonly name: string
  values(): AsyncIterable<{ readonly kind: 'file' | 'directory'; readonly name: string }>
}

interface FolderEntry {
  readonly name: string
  readonly file: () => Promise<File>
  readonly handle: FileHandleLike | null
}

/** Browsers hide real paths; remember which opened folder a file handle came from. */
const folderOfHandle = new WeakMap<object, string>()

/** Name of the folder a handle was opened from, or null when it was opened on its own. */
export const folderOf = (handle: FileHandleLike | null): string | null =>
  (handle && folderOfHandle.get(handle)) || null

interface PathBridge {
  pathOf?(file: File): string
}

/** True in the desktop app, the only place a file's real path can be known. */
export const canGetRealPath = (): boolean =>
  typeof (window as unknown as { qaDesktop?: PathBridge }).qaDesktop?.pathOf === 'function'

/**
 * The file's real location on disk. Only the desktop app can know it; on the web, or when the
 * shell cannot tell, this is null and callers fall back to the folder and file name.
 */
export async function realPathOf(handle: FileHandleLike | null): Promise<string | null> {
  const bridge = (window as unknown as { qaDesktop?: PathBridge }).qaDesktop
  if (!handle || !bridge?.pathOf) return null
  try {
    return bridge.pathOf(await handle.getFile()) || null
  } catch {
    return null
  }
}

const hasExtension = (name: string, extensions: ReadonlySet<string>): boolean =>
  name.includes('.') && extensions.has(name.slice(name.lastIndexOf('.') + 1).toLowerCase())

async function readEntries(entries: readonly FolderEntry[], folder: string): Promise<OpenedFolder> {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name))
  const files: OpenedFile[] = []
  let skipped = Math.max(0, sorted.length - MAX_FOLDER_FILES)
  for (const entry of sorted.slice(0, MAX_FOLDER_FILES)) {
    try {
      files.push(await readFile(await entry.file(), entry.handle))
    } catch {
      skipped += 1
    }
  }
  return { name: folder, files, skipped }
}

function openFolderWithInput(extensions: ReadonlySet<string>): Promise<OpenedFolder | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.setAttribute('webkitdirectory', '')
    input.addEventListener('cancel', () => resolve(null))
    input.addEventListener('change', () => {
      const all = [...(input.files ?? [])]
      if (all.length === 0) {
        resolve(null)
        return
      }
      const folder = all[0].webkitRelativePath.split('/')[0] ?? ''
      // Direct children only: "folder/name.ext" has exactly one slash.
      const entries = all
        .filter((f) => f.webkitRelativePath.split('/').length === 2 && hasExtension(f.name, extensions))
        .map((file): FolderEntry => ({ name: file.name, file: async () => file, handle: null }))
      readEntries(entries, folder).then(resolve, reject)
    })
    input.click()
  })
}

/** Read every file directly inside a folder (not its sub-folders) whose extension is one of `kinds`. */
export async function openFolderFiles(kinds: readonly FileKind[]): Promise<OpenedFolder | null> {
  const extensions: ReadonlySet<string> = new Set(kinds.flatMap((kind) => kind.extensions.map((e) => e.toLowerCase())))
  const pick = (window as unknown as { showDirectoryPicker?: (o: { mode: 'read' }) => Promise<DirectoryHandleLike> })
    .showDirectoryPicker
  if (!pick) return openFolderWithInput(extensions)
  try {
    const dir = await pick.call(window, { mode: 'read' })
    const entries: FolderEntry[] = []
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || !hasExtension(entry.name, extensions)) continue
      const handle = entry as unknown as FileHandleLike
      folderOfHandle.set(handle, dir.name)
      entries.push({ name: entry.name, file: () => handle.getFile(), handle })
    }
    return await readEntries(entries, dir.name)
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}

export function downloadText(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function saveTextFile(
  doc: DocSnapshot,
  kind: FileKind,
  forceNew: boolean,
): Promise<SavedFile | null> {
  const api = picker()
  if (!api.showSaveFilePicker) {
    downloadText(doc.name, doc.text, kind.mime)
    return { name: doc.name, handle: null }
  }
  try {
    const handle =
      !forceNew && doc.handle
        ? doc.handle
        : await api.showSaveFilePicker({
            suggestedName: doc.name,
            types: pickerTypes([kind]),
          })
    const writable = await handle.createWritable()
    await writable.write(doc.text)
    await writable.close()
    return { name: handle.name, handle }
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}

export function downloadBytes(name: string, bytes: Uint8Array, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Like saveTextFile, for binary content. Without the picker API it downloads instead. */
export async function saveBinaryFile(
  name: string,
  bytes: Uint8Array,
  kind: FileKind,
  existing: FileHandleLike | null,
  forceNew: boolean,
): Promise<SavedFile | null> {
  const api = picker()
  if (!api.showSaveFilePicker) {
    downloadBytes(name, bytes, kind.mime)
    return { name, handle: null }
  }
  try {
    const handle =
      !forceNew && existing
        ? existing
        : await api.showSaveFilePicker({ suggestedName: name, types: pickerTypes([kind]) })
    const writable = await handle.createWritable()
    await writable.write(bytes)
    await writable.close()
    return { name: handle.name, handle }
  } catch (e) {
    if (isAbort(e)) return null
    throw e
  }
}
