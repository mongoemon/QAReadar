const ANCHOR = /export const CHANGELOG: readonly Release\[\] = \[(\r?\n)/

/**
 * Add `entry` (written with LF) at the top of the CHANGELOG array, in the file's own line endings.
 * Null when the array is not found.
 */
export function insertEntry(source, entry) {
  const match = ANCHOR.exec(source)
  if (!match) return null
  const at = match.index + match[0].length
  return source.slice(0, at) + entry.replace(/\n/g, match[1]) + source.slice(at)
}
