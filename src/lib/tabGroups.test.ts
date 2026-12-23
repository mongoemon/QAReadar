import { describe, expect, it } from 'vitest'
import {
  addToGroup,
  createGroup,
  groupOf,
  indexAfterGroup,
  indexBefore,
  membersOf,
  noGroups,
  prune,
  regroupMoved,
  removeFromGroup,
  toggleCollapsed,
  ungroup,
  updateGroup,
  visibleIds,
} from './tabGroups'

const order = ['a', 'b', 'c', 'd']

describe('tab groups', () => {
  it('creates a group around one tab with a fresh colour each time', () => {
    const one = createGroup(noGroups, 'a', 'g1')
    const two = createGroup(one, 'b', 'g2')
    expect(groupOf(two, 'a')?.id).toBe('g1')
    expect(groupOf(two, 'c')).toBeUndefined()
    expect(two.groups[0].color).not.toBe(two.groups[1].color)
  })

  it('moving a tab to another group empties and removes the old one', () => {
    const state = addToGroup(createGroup(createGroup(noGroups, 'a', 'g1'), 'b', 'g2'), 'a', 'g2')
    expect(state.groups.map((g) => g.id)).toEqual(['g2'])
    expect(membersOf(state, order, 'g2')).toEqual(['a', 'b'])
  })

  it('ignores an unknown group', () => {
    expect(addToGroup(noGroups, 'a', 'nope')).toBe(noGroups)
  })

  it('removing the last member drops the group', () => {
    expect(removeFromGroup(createGroup(noGroups, 'a', 'g1'), 'a').groups).toEqual([])
  })

  it('renames, recolours and collapses without touching members', () => {
    const state = toggleCollapsed(updateGroup(createGroup(noGroups, 'a', 'g1'), 'g1', { name: 'Docs', color: 'red' }), 'g1')
    expect(state.groups[0]).toMatchObject({ name: 'Docs', color: 'red', collapsed: true })
    expect(groupOf(state, 'a')?.id).toBe('g1')
  })

  it('ungroup keeps nothing but the tabs', () => {
    const state = ungroup(addToGroup(createGroup(noGroups, 'a', 'g1'), 'b', 'g1'), 'g1')
    expect(state).toEqual(noGroups)
  })

  it('prune forgets closed tabs and emptied groups', () => {
    const state = addToGroup(createGroup(noGroups, 'a', 'g1'), 'b', 'g1')
    expect(membersOf(prune(state, ['b', 'c']), order, 'g1')).toEqual(['b'])
    expect(prune(state, ['c']).groups).toEqual([])
    expect(prune(state, ['a', 'b'])).toBe(state)
  })

  it('a collapsed group shows only its active tab', () => {
    let state = addToGroup(createGroup(noGroups, 'b', 'g1'), 'c', 'g1')
    state = toggleCollapsed(state, 'g1')
    expect(visibleIds(state, order, 'a')).toEqual(['a', 'd'])
    expect(visibleIds(state, order, 'c')).toEqual(['a', 'c', 'd'])
  })

  it('computes where a dragged tab lands', () => {
    expect(indexBefore(order, 'a', 'd')).toBe(2)
    expect(indexBefore(order, 'd', 'a')).toBe(0)
    expect(indexBefore(order, 'a', null)).toBe(3)
  })

  it('finds the slot right after a group', () => {
    const state = addToGroup(createGroup(noGroups, 'b', 'g1'), 'c', 'g1')
    expect(indexAfterGroup(state, order, 'a', 'g1')).toBe(2)
    expect(indexAfterGroup(state, order, 'd', 'g1')).toBe(3)
    expect(indexAfterGroup(state, order, 'c', 'g1')).toBe(2)
  })

  describe('regroupMoved', () => {
    const grouped = addToGroup(createGroup(noGroups, 'a', 'g1'), 'b', 'g1')

    it('joins a group when dropped between its tabs', () => {
      const moved = regroupMoved(grouped, ['a', 'd', 'b', 'c'], 'd')
      expect(groupOf(moved, 'd')?.id).toBe('g1')
    })

    it('stays in its own group at the edge', () => {
      expect(regroupMoved(grouped, ['b', 'a', 'c', 'd'], 'a')).toBe(grouped)
    })

    it('leaves the group when dropped away from it', () => {
      const moved = regroupMoved(grouped, ['b', 'c', 'd', 'a'], 'a')
      expect(groupOf(moved, 'a')).toBeUndefined()
      expect(groupOf(moved, 'b')?.id).toBe('g1')
    })

    it('does not join a group at its edge from outside', () => {
      expect(regroupMoved(grouped, ['a', 'b', 'd', 'c'], 'd')).toBe(grouped)
    })
  })
})
