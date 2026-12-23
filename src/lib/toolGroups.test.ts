import { describe, expect, it } from 'vitest'
import { TAB_GROUPS, orderByGroups } from './toolGroups'

describe('toolGroups', () => {
  it('lists every tool in exactly one group', () => {
    const all = TAB_GROUPS.flatMap((g) => g.members)
    expect(new Set(all).size).toBe(all.length)
    expect([...all].sort()).toEqual(['curl', 'json', 'locator', 'markdown', 'merge', 'pdf', 'text', 'youtube'])
  })

  it('orders tabs by group, unknown ids last', () => {
    const ids = ['youtube', 'json', 'x', 'markdown', 'pdf'].map((id) => ({ id }))
    expect(orderByGroups(ids).map((i) => i.id)).toEqual(['markdown', 'pdf', 'json', 'youtube', 'x'])
  })
})
