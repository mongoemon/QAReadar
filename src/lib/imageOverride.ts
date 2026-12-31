// Replacements the user picks for images that did not load: a file, a file found in a folder, or an
// address. They only change what the screen requests (see ui/markdown/imageLoader.ts); the Markdown
// source is never touched. Pure helpers: the menu and pickers live in ui/markdown/imageFix.ts.

export interface FileHandleRead {
  getFile(): Promise<File>
}

/** The part of FileSystemDirectoryHandle used here. */
export interface DirLike {
  getDirectoryHandle(name: string): Promise<DirLike>
  getFileHandle(name: string): Promise<FileHandleRead>
  values(): AsyncIterable<{ readonly kind: 'file' | 'directory'; readonly name: string }>
}

/** Folders read by the fallback search before it gives up, so a huge tree cannot stall the page. */
const MAX_SEARCHED_FOLDERS = 500
const IGNORED_FOLDER = /^(\.|node_modules$)/
const MISSING = new Set(['NotFoundError', 'TypeMismatchError'])

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** The folder and file names of an image address, without host, drive, `.`/`..`, query or anchor. */
export function pathSegments(src: string): string[] {
  const path = src
    .replace(/[?#].*$/, '')
    .replace(/^[a-z][a-z0-9+.-]+:\/\/[^/]*/i, '')
    .replace(/^[a-z]:/i, '')
  return path
    .split(/[\\/]/)
    .map(decode)
    .filter((part) => part !== '' && part !== '.' && part !== '..')
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The file whose path ends like the source does, for as many names as possible; the name must match. */
export function bestMatch<T extends { readonly path: string }>(files: readonly T[], src: string): T | null {
  const wanted = pathSegments(src).reverse()
  let best: T | null = null
  let score = 0
  for (const file of files) {
    const parts = pathSegments(file.path).reverse()
    let n = 0
    while (n < wanted.length && n < parts.length && sameName(wanted[n], parts[n])) n += 1
    if (n > score) {
      best = file
      score = n
    }
  }
  return best
}

/** Null when there is nothing by that name; anything else (e.g. lost permission) is a real error. */
async function orNull<T>(lookup: Promise<T>): Promise<T | null> {
  try {
    return await lookup
  } catch (error) {
    // A TypeError means the name itself is not one a folder can hold.
    if (error instanceof TypeError || MISSING.has((error as Error).name)) return null
    throw error
  }
}

async function fileAt(dir: DirLike, path: readonly string[]): Promise<File | null> {
  let folder: DirLike = dir
  for (const name of path.slice(0, -1)) {
    const next = await orNull(folder.getDirectoryHandle(name))
    if (!next) return null
    folder = next
  }
  const handle = await orNull(folder.getFileHandle(path[path.length - 1]))
  return handle ? handle.getFile() : null
}

async function searchByName(root: DirLike, name: string): Promise<File | null> {
  const queue: DirLike[] = [root]
  for (let i = 0; i < queue.length && i < MAX_SEARCHED_FOLDERS; i += 1) {
    const direct = await fileAt(queue[i], [name])
    if (direct) return direct
    for await (const entry of queue[i].values()) {
      if (entry.kind !== 'directory' || IGNORED_FOLDER.test(entry.name)) continue
      queue.push(await queue[i].getDirectoryHandle(entry.name))
    }
  }
  return null
}

/**
 * Find an image in a chosen folder. Looks up only the paths it needs (longest tail of the address
 * first), and searches sub-folders for the file name only when none of those exist.
 */
export async function findInDirectory(dir: DirLike, src: string): Promise<File | null> {
  const parts = pathSegments(src)
  if (parts.length === 0) return null
  for (let start = 0; start < parts.length; start += 1) {
    const file = await fileAt(dir, parts.slice(start))
    if (file) return file
  }
  return searchByName(dir, parts[parts.length - 1])
}

/** Addresses a user may type: web images and inline image data. */
export const isImageAddress = (value: string): boolean => /^(https?:\/\/\S+|data:image\/\S+)$/i.test(value)

export interface OverrideStore {
  get(docId: string, src: string): string | undefined
  set(docId: string, src: string, url: string): void
  delete(docId: string, src: string): void
  /** Drop everything a closed document held. */
  forget(docId: string): void
}

/** Replacements live for this session only. Blob addresses are released when they are dropped. */
export function createOverrideStore(revoke: (url: string) => void = (url) => URL.revokeObjectURL(url)): OverrideStore {
  const docs = new Map<string, Map<string, string>>()
  const release = (url: string | undefined): void => {
    if (url?.startsWith('blob:')) revoke(url)
  }
  return {
    get: (docId, src) => docs.get(docId)?.get(src),
    set(docId, src, url) {
      const entries = docs.get(docId) ?? new Map<string, string>()
      release(entries.get(src))
      entries.set(src, url)
      docs.set(docId, entries)
    },
    delete(docId, src) {
      release(docs.get(docId)?.get(src))
      docs.get(docId)?.delete(src)
    },
    forget(docId) {
      docs.get(docId)?.forEach(release)
      docs.delete(docId)
    },
  }
}
