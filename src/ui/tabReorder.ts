/** Mime type that marks a drag as "a tab being reordered", so file drops are left alone. */
const TAB_DRAG = 'application/x-mdreadar-tab'

/** Slot (0..n) a pointer at `x` falls into, given the horizontal midpoint of each item. */
export const dropSlot = (midpoints: readonly number[], x: number): number =>
  midpoints.filter((mid) => mid <= x).length

/** Index the dragged item ends up at when dropped into `slot` (the slot counts before removal). */
export const slotToIndex = (from: number, slot: number): number => (slot > from ? slot - 1 : slot)

export interface TabReorderOptions {
  readonly container: HTMLElement
  /** Selector of the draggable tabs inside the container. */
  readonly itemSelector: string
  /** Called once per completed drop that changes the order. */
  onMove(from: number, to: number): void
}

/**
 * Let the tabs in `container` be dragged into a new order. Tabs are looked up on every event,
 * so the container can be redrawn freely; the drop position is shown with a bar on the tab edge.
 */
export function enableTabReorder({ container, itemSelector, onMove }: TabReorderOptions): void {
  let dragFrom = -1

  const items = (): HTMLElement[] => [...container.querySelectorAll<HTMLElement>(itemSelector)]
  const isOurDrag = (ev: DragEvent): boolean => dragFrom !== -1 && (ev.dataTransfer?.types.includes(TAB_DRAG) ?? false)

  function clearMarks(): void {
    for (const item of items()) item.classList.remove('drop-before', 'drop-after')
  }

  /** Tabs can wrap onto several rows: an item is "before" the pointer when it is on a row above, or left of it on the same row. */
  function slotAt(ev: DragEvent): number {
    return items().filter((item) => {
      const box = item.getBoundingClientRect()
      return box.bottom <= ev.clientY || (box.top <= ev.clientY && box.left + box.width / 2 <= ev.clientX)
    }).length
  }

  function mark(slot: number): void {
    clearMarks()
    const all = items()
    if (slot < all.length) all[slot].classList.add('drop-before')
    else all.at(-1)?.classList.add('drop-after')
  }

  container.addEventListener('dragstart', (ev) => {
    const item = (ev.target as HTMLElement | null)?.closest?.<HTMLElement>(itemSelector)
    if (!item || !ev.dataTransfer) return
    dragFrom = items().indexOf(item)
    ev.dataTransfer.setData(TAB_DRAG, String(dragFrom))
    ev.dataTransfer.effectAllowed = 'move'
    item.classList.add('dragging')
  })

  container.addEventListener('dragover', (ev) => {
    if (!isOurDrag(ev)) return
    ev.preventDefault()
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
    mark(slotAt(ev))
  })

  container.addEventListener('dragleave', (ev) => {
    if (!container.contains(ev.relatedTarget as Node | null)) clearMarks()
  })

  container.addEventListener('drop', (ev) => {
    if (!isOurDrag(ev)) return
    ev.preventDefault()
    const from = dragFrom
    const to = slotToIndex(from, slotAt(ev))
    dragFrom = -1
    clearMarks()
    if (to !== from) onMove(from, to)
  })

  container.addEventListener('dragend', () => {
    dragFrom = -1
    clearMarks()
    for (const item of items()) item.classList.remove('dragging')
  })
}
