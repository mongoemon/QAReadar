import type { MessageKey } from './i18n'

export interface TabGroupDef {
  readonly id: string
  readonly label: MessageKey
  /** Tab ids, in display order. */
  readonly members: readonly string[]
}

/** The top bar shows these few groups instead of every tool; only the open group lists its tools. */
export const TAB_GROUPS: readonly TabGroupDef[] = [
  { id: 'docs', label: 'group.docs', members: ['markdown', 'text', 'pdf'] },
  { id: 'data', label: 'group.data', members: ['json', 'merge'] },
  { id: 'tools', label: 'group.tools', members: ['locator', 'curl', 'youtube'] },
]

/** Sort `items` into group order (a tab in no group goes last). */
export function orderByGroups<T extends { readonly id: string }>(items: readonly T[]): readonly T[] {
  const flat = TAB_GROUPS.flatMap((g) => g.members)
  const rank = (id: string): number => {
    const i = flat.indexOf(id)
    return i === -1 ? flat.length : i
  }
  return [...items].sort((a, b) => rank(a.id) - rank(b.id))
}
