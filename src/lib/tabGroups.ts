/**
 * Groups for the document tabs: a named, coloured run of neighbouring tabs that can be
 * collapsed together. The groups live next to the documents (by id), never inside them,
 * so a tab that owns a DocSet needs no change to support them.
 */

export const GROUP_COLORS = ['blue', 'red', 'green', 'amber', 'purple', 'teal', 'pink', 'gray'] as const
export type GroupColor = (typeof GROUP_COLORS)[number]

export interface TabGroup {
  readonly id: string
  readonly name: string
  readonly color: GroupColor
  readonly collapsed: boolean
}

export interface TabGroups {
  readonly groups: readonly TabGroup[]
  /** document id → group id; a document that is not listed is ungrouped. */
  readonly members: Readonly<Record<string, string>>
}

export const noGroups: TabGroups = { groups: [], members: {} }

export const groupById = (state: TabGroups, id: string): TabGroup | undefined =>
  state.groups.find((g) => g.id === id)

export const groupOf = (state: TabGroups, docId: string): TabGroup | undefined => {
  const id = state.members[docId]
  return id === undefined ? undefined : groupById(state, id)
}

/** Ids of the documents in `groupId`, in tab order. */
export const membersOf = (state: TabGroups, order: readonly string[], groupId: string): string[] =>
  order.filter((id) => state.members[id] === groupId)

/** The first colour no group uses yet, then round again. */
export function nextColor(state: TabGroups): GroupColor {
  const used = new Set(state.groups.map((g) => g.color))
  return GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[state.groups.length % GROUP_COLORS.length]
}

function withMember(state: TabGroups, docId: string, groupId: string | null): TabGroups {
  const { [docId]: _gone, ...rest } = state.members
  return { ...state, members: groupId === null ? rest : { ...rest, [docId]: groupId } }
}

/** Drop groups nobody belongs to any more. */
function dropEmpty(state: TabGroups): TabGroups {
  const used = new Set(Object.values(state.members))
  const groups = state.groups.filter((g) => used.has(g.id))
  return groups.length === state.groups.length ? state : { ...state, groups }
}

export function createGroup(state: TabGroups, docId: string, id: string): TabGroups {
  const group: TabGroup = { id, name: '', color: nextColor(state), collapsed: false }
  return dropEmpty(withMember({ ...state, groups: [...state.groups, group] }, docId, id))
}

export const addToGroup = (state: TabGroups, docId: string, groupId: string): TabGroups =>
  groupById(state, groupId) ? dropEmpty(withMember(state, docId, groupId)) : state

export const removeFromGroup = (state: TabGroups, docId: string): TabGroups =>
  dropEmpty(withMember(state, docId, null))

export function updateGroup(
  state: TabGroups,
  groupId: string,
  patch: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>,
): TabGroups {
  return { ...state, groups: state.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }
}

export function toggleCollapsed(state: TabGroups, groupId: string): TabGroups {
  const group = groupById(state, groupId)
  return group ? updateGroup(state, groupId, { collapsed: !group.collapsed }) : state
}

/** Dissolve the group; its tabs stay where they are. */
export function ungroup(state: TabGroups, groupId: string): TabGroups {
  const members = Object.fromEntries(Object.entries(state.members).filter(([, g]) => g !== groupId))
  return { groups: state.groups.filter((g) => g.id !== groupId), members }
}

/** Forget documents that were closed (and the groups that emptied with them). */
export function prune(state: TabGroups, docIds: readonly string[]): TabGroups {
  const alive = new Set(docIds)
  const entries = Object.entries(state.members)
  const kept = entries.filter(([id]) => alive.has(id))
  if (kept.length === entries.length) return state
  return dropEmpty({ ...state, members: Object.fromEntries(kept) })
}

/**
 * Tabs drawn right now: a collapsed group shows only its active tab (so the open document
 * never vanishes), every other tab shows.
 */
export function visibleIds(state: TabGroups, order: readonly string[], activeId: string): string[] {
  return order.filter((id) => {
    const group = groupOf(state, id)
    return !group?.collapsed || id === activeId
  })
}

/**
 * Index `docId` ends up at when moved to sit right before `beforeId` (or last when null).
 * `order` is the full tab order, hidden tabs included.
 */
export function indexBefore(order: readonly string[], docId: string, beforeId: string | null): number {
  const rest = order.filter((id) => id !== docId)
  const at = beforeId === null ? -1 : rest.indexOf(beforeId)
  return at === -1 ? rest.length : at
}

/** Index `docId` ends up at when moved to sit right after the last other tab of `groupId`. */
export function indexAfterGroup(state: TabGroups, order: readonly string[], docId: string, groupId: string): number {
  const rest = order.filter((id) => id !== docId)
  const last = rest.reduce((found, id, i) => (state.members[id] === groupId ? i : found), -1)
  return last === -1 ? order.indexOf(docId) : last + 1
}

/**
 * After `docId` was dragged to its new place in `order`, decide its group: between two tabs of
 * one group it joins that group, at the edge of its own group it stays, anywhere else it is loose.
 */
export function regroupMoved(state: TabGroups, order: readonly string[], docId: string): TabGroups {
  const at = order.indexOf(docId)
  if (at === -1) return state
  const before = order[at - 1] === undefined ? undefined : state.members[order[at - 1]]
  const after = order[at + 1] === undefined ? undefined : state.members[order[at + 1]]
  const own = state.members[docId]
  let target: string | undefined
  if (before !== undefined && before === after) target = before
  else if (own !== undefined && (own === before || own === after)) target = own
  if (target === own) return state
  return dropEmpty(withMember(state, docId, target ?? null))
}
