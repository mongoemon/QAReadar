import { describe, expect, it } from 'vitest'
import { dropSlot, slotToIndex } from './tabReorder'

describe('tab reorder geometry', () => {
  it('finds the slot from item midpoints', () => {
    const mids = [50, 150, 250]
    expect(dropSlot(mids, 10)).toBe(0)
    expect(dropSlot(mids, 100)).toBe(1)
    expect(dropSlot(mids, 200)).toBe(2)
    expect(dropSlot(mids, 999)).toBe(3)
  })

  it('maps a slot to the final index after the dragged tab is removed', () => {
    expect(slotToIndex(0, 3)).toBe(2)
    expect(slotToIndex(2, 0)).toBe(0)
    expect(slotToIndex(1, 1)).toBe(1)
    expect(slotToIndex(1, 2)).toBe(1)
  })
})
