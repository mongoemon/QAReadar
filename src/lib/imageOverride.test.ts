import { describe, expect, it, vi } from 'vitest'
import { bestMatch, createOverrideStore, findInDirectory, isImageAddress, pathSegments, type DirLike } from './imageOverride'

/** A fake directory tree: an object is a folder, a string is a file (its content names it). */
interface Tree {
  [name: string]: Tree | string
}

const dirOf = (tree: Tree): DirLike => ({
  async getDirectoryHandle(name) {
    const child = tree[name]
    if (typeof child !== 'object') throw new DOMException('missing', 'NotFoundError')
    return dirOf(child)
  },
  async getFileHandle(name) {
    const child = tree[name]
    if (typeof child !== 'string') throw new DOMException('missing', 'NotFoundError')
    return { getFile: async () => ({ name: child }) as unknown as File }
  },
  async *values() {
    for (const [name, child] of Object.entries(tree)) {
      yield { kind: typeof child === 'string' ? ('file' as const) : ('directory' as const), name }
    }
  },
})

const found = async (tree: Tree, src: string): Promise<string | null> =>
  (await findInDirectory(dirOf(tree), src))?.name ?? null

describe('pathSegments', () => {
  it('drops dots, drive letters, queries and decodes escapes', () => {
    expect(pathSegments('../assets/./my%20pic.png?v=2#x')).toEqual(['assets', 'my pic.png'])
    expect(pathSegments('C:\\docs\\img\\a.png')).toEqual(['docs', 'img', 'a.png'])
    expect(pathSegments('file:///home/u/a.png')).toEqual(['home', 'u', 'a.png'])
  })

  it('drops the host of a web address and keeps a bad escape as written', () => {
    expect(pathSegments('https://host.test/a/b.png')).toEqual(['a', 'b.png'])
    expect(pathSegments('100%.png')).toEqual(['100%.png'])
  })
})

describe('findInDirectory', () => {
  it('prefers the longest matching tail of the path', async () => {
    const tree = { img: { 'a.png': 'nested' }, 'a.png': 'top' }
    expect(await found(tree, '../x/img/a.png')).toBe('nested')
  })

  it('falls back to searching sub-folders by file name', async () => {
    expect(await found({ deep: { er: { 'a.png': 'deep' } } }, 'gone/a.png')).toBe('deep')
  })

  it('does not look inside node_modules or hidden folders, and returns null when absent', async () => {
    const tree = { node_modules: { 'a.png': 'x' }, '.git': { 'a.png': 'y' } }
    expect(await found(tree, 'a.png')).toBeNull()
  })
})

describe('bestMatch', () => {
  const file = (path: string): { path: string } => ({ path })

  it('picks the file sharing the longest tail with the source', () => {
    const files = [file('root/a.png'), file('root/img/a.png'), file('root/b.png')]
    expect(bestMatch(files, 'docs/img/a.png')?.path).toBe('root/img/a.png')
    expect(bestMatch(files, 'zzz.png')).toBeNull()
  })
})

describe('isImageAddress', () => {
  it('accepts web and image data addresses only', () => {
    expect(isImageAddress('https://host.test/a.png')).toBe(true)
    expect(isImageAddress('http://host.test/a')).toBe(true)
    expect(isImageAddress('data:image/png;base64,AAAA')).toBe(true)
    expect(isImageAddress('javascript:alert(1)')).toBe(false)
    expect(isImageAddress('data:text/html,x')).toBe(false)
    expect(isImageAddress('a.png')).toBe(false)
    expect(isImageAddress('')).toBe(false)
  })
})

describe('createOverrideStore', () => {
  it('keeps replacements per document and releases blob addresses', () => {
    const revoke = vi.fn()
    const store = createOverrideStore(revoke)
    store.set('d1', 'a.png', 'blob:1')
    store.set('d2', 'a.png', 'https://host.test/a.png')
    expect(store.get('d1', 'a.png')).toBe('blob:1')
    expect(store.get('d2', 'a.png')).toBe('https://host.test/a.png')

    store.set('d1', 'a.png', 'blob:2')
    expect(revoke).toHaveBeenLastCalledWith('blob:1')
    store.delete('d1', 'a.png')
    expect(revoke).toHaveBeenLastCalledWith('blob:2')
    expect(store.get('d1', 'a.png')).toBeUndefined()
  })

  it('releases everything a closed document held', () => {
    const revoke = vi.fn()
    const store = createOverrideStore(revoke)
    store.set('d1', 'a.png', 'blob:1')
    store.set('d1', 'b.png', 'https://host.test/b.png')
    store.forget('d1')
    expect(revoke.mock.calls).toEqual([['blob:1']])
    expect(store.get('d1', 'b.png')).toBeUndefined()
  })
})
