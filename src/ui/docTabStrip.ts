import { isDocDirty, moveItem, otherDocs, type Doc, type DocSet } from '../lib/docSet'
import { t } from '../lib/i18n'
import { shortcutLabel } from '../lib/shortcuts'
import {
  addToGroup,
  createGroup,
  GROUP_COLORS,
  groupById,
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
  type GroupColor,
  type TabGroup,
  type TabGroups,
} from '../lib/tabGroups'
import { canGetRealPath, folderOf, realPathOf } from '../lib/fileAccess'
import { copyText } from './clipboard'
import { el } from './dom'
import { icon } from './icons'
import { showMenu, type MenuAt, type MenuItem } from './menu'
import { enableTabReorder } from './tabReorder'
import { toast } from './toast'

/** What the strip needs from the tab that owns the documents. */
export interface DocTabStripOptions {
  readonly signal?: AbortSignal
  /** Command ids whose shortcuts appear in the tooltips and menu hints. */
  readonly commands: { readonly newDoc: string; readonly duplicate: string; readonly close: string }
  getSet(): DocSet
  newDocument(): void
  switchTo(id: string): void
  duplicate(id: string): void
  close(id: string): void
  closeOthers(id: string): void
  /** Drag-and-drop: put document `id` at `toIndex`. */
  move(id: string, toIndex: number): void
  /** A mark before the name and the tooltip that explains it; null for an ordinary tab. */
  decorate?(doc: Doc): { readonly mark: Node; readonly title: string } | null
  /** More entries at the end of a document tab's context menu. */
  extraItems?(id: string): readonly MenuItem[]
}

export interface DocTabStrip {
  readonly element: HTMLElement
  /** Redraw from the current documents, language and shortcuts. */
  render(): void
}

/** "Label (shortcut)" for a tooltip, or just the label when the command has no shortcut. */
function withKey(label: string, id: string): string {
  const key = shortcutLabel(id)
  return key ? `${label} (${key})` : label
}

/**
 * The row of document tabs. Click switches, middle-click closes, right-click (or Shift+F10)
 * opens the document menu; dragging a tab reorders; double-clicking the empty part creates a new document.
 */
export function createDocTabStrip(options: DocTabStripOptions): DocTabStrip {
  const { commands } = options
  const element = el('div', { class: 'doc-tabs', role: 'tablist' })
  let groups: TabGroups = noGroups
  let groupSeq = 0
  const orderIds = (): string[] => options.getSet().docs.map((d) => d.id)
  const groupLabel = (g: TabGroup): string => g.name || t(`grp.color.${g.color}`)

  const newItem = (): MenuItem => ({
    label: t('md.newDoc'),
    icon: 'plus',
    hint: shortcutLabel(commands.newDoc),
    run: () => options.newDocument(),
  })

  async function copyDocText(id: string, pick: (doc: Doc) => string | Promise<string>): Promise<void> {
    const doc = options.getSet().docs.find((d) => d.id === id)
    if (!doc) return
    const value = await pick(doc)
    const ok = await copyText(value)
    toast(ok ? t('md.copiedFileName', { name: value }) : t('msg.clipboard'), !ok)
  }

  // The desktop app knows the real path. Browsers never reveal it, so there "path" is
  // folder/name when the file came from an opened folder, and "relative path" is the name inside that folder.
  const pathOf = async (doc: Doc): Promise<string> => {
    const real = await realPathOf(doc.handle)
    if (real) return real
    const folder = folderOf(doc.handle)
    return folder ? `${folder}/${doc.name}` : doc.name
  }

  function showDocMenu(id: string, at: MenuAt): void {
    showMenu(
      [
        newItem(),
        { label: t('md.duplicateDoc'), icon: 'duplicate', hint: shortcutLabel(commands.duplicate), run: () => options.duplicate(id) },
        { label: t('md.closeTip'), icon: 'close', hint: shortcutLabel(commands.close), run: () => options.close(id) },
        { label: t('md.closeOthers'), disabled: otherDocs(options.getSet(), id).length === 0, run: () => options.closeOthers(id) },
        // Browsers hide a file's real path, so these two exist only in the desktop app.
        ...(canGetRealPath()
          ? [
              { label: t('md.copyPath'), run: () => void copyDocText(id, pathOf) },
              { label: t('md.copyRelativePath'), run: () => void copyDocText(id, (d) => d.name) },
            ]
          : []),
        { label: t('md.copyFileName'), run: () => void copyDocText(id, (d) => d.name) },
        ...groupItems(id),
        ...(options.extraItems?.(id) ?? []),
      ],
      at,
      t('md.docMenuAria'),
    )
  }

  /** Put `id` into `groupId`, moving the tab next to the rest of that group. */
  function joinGroup(id: string, groupId: string): void {
    groups = addToGroup(groups, id, groupId)
    options.move(id, indexAfterGroup(groups, orderIds(), id, groupId))
    render()
  }

  function leaveGroup(id: string): void {
    const own = groups.members[id]
    // Step out on the far side of the group so what is left of it stays in one piece.
    const target = own === undefined ? -1 : indexAfterGroup(groups, orderIds(), id, own)
    groups = removeFromGroup(groups, id)
    if (target !== -1) options.move(id, target)
    render()
  }

  function startGroup(id: string): void {
    const groupId = `g${++groupSeq}`
    groups = createGroup(groups, id, groupId)
    render()
    const chip = element.querySelector<HTMLElement>(`[data-group="${groupId}"]`)
    if (chip) editGroup(groupId, chip)
  }

  function groupItems(id: string): MenuItem[] {
    const own = groupOf(groups, id)
    const others = groups.groups.filter((g) => g.id !== own?.id)
    return [
      own
        ? { label: t('grp.remove'), run: () => leaveGroup(id) }
        : { label: t('grp.new'), run: () => startGroup(id) },
      ...(own ? [{ label: t('grp.new'), run: () => startGroup(id) }] : []),
      ...others.map((g) => ({ label: t('grp.addTo', { name: groupLabel(g) }), run: () => joinGroup(id, g.id) })),
    ]
  }

  function closeGroup(groupId: string): void {
    const ids = membersOf(groups, orderIds(), groupId)
    if (ids.length > 1 && !window.confirm(t('grp.confirmClose', { n: ids.length }))) return
    for (const id of ids) options.close(id)
    render()
  }

  function showGroupMenu(groupId: string, at: MenuAt, anchor: HTMLElement): void {
    const group = groupById(groups, groupId)
    if (!group) return
    showMenu(
      [
        { label: t('grp.rename'), run: () => editGroup(groupId, anchor) },
        {
          label: group.collapsed ? t('grp.expand') : t('grp.collapse'),
          run: () => {
            groups = toggleCollapsed(groups, groupId)
            render()
          },
        },
        {
          label: t('grp.ungroup'),
          run: () => {
            groups = ungroup(groups, groupId)
            render()
          },
        },
        { label: t('grp.close'), icon: 'close', run: () => closeGroup(groupId) },
      ],
      at,
      t('grp.menuAria'),
    )
  }

  /** A small popover under the chip: type a name, pick a colour. */
  function editGroup(groupId: string, anchor: HTMLElement): void {
    const group = groupById(groups, groupId)
    if (!group) return
    const input = el('input', { class: 'group-name', type: 'text', maxlength: '40', 'aria-label': t('grp.name'), placeholder: t('grp.name') })
    input.value = group.name
    const swatches = GROUP_COLORS.map((color) => {
      const swatch = el('button', {
        class: `group-swatch gc-${color}${color === group.color ? ' on' : ''}`,
        type: 'button',
        'aria-label': t(`grp.color.${color}`),
        title: t(`grp.color.${color}`),
      })
      swatch.addEventListener('click', () => {
        groups = updateGroup(groups, groupId, { color: color as GroupColor })
        for (const other of swatches) other.classList.toggle('on', other === swatch)
        render()
      })
      return swatch
    })
    const panel = el('div', { class: 'group-editor', role: 'dialog', 'aria-label': t('grp.editAria') }, input, el('div', { class: 'group-swatches' }, ...swatches))
    const box = anchor.getBoundingClientRect()
    panel.style.left = `${Math.max(4, box.left)}px`
    panel.style.top = `${box.bottom + 4}px`
    document.body.append(panel)

    const close = (): void => {
      document.removeEventListener('pointerdown', onOutside, true)
      options.signal?.removeEventListener('abort', close)
      panel.remove()
    }
    const commit = (): void => {
      close()
      if (groupById(groups, groupId)) {
        groups = updateGroup(groups, groupId, { name: input.value.trim() })
        render()
      }
    }
    function onOutside(ev: Event): void {
      if (!panel.contains(ev.target as Node | null)) commit()
    }
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === 'Escape') {
        ev.preventDefault()
        commit()
      }
    })
    document.addEventListener('pointerdown', onOutside, true)
    options.signal?.addEventListener('abort', close, { once: true })
    input.focus()
    input.select()
  }

  function renderChip(group: TabGroup): HTMLElement {
    const chip = el(
      'button',
      {
        class: `doc-group-chip gc-${group.color}${group.name ? '' : ' unnamed'}`,
        type: 'button',
        'data-group': group.id,
        'aria-expanded': String(!group.collapsed),
        title: t('grp.chipTip', { name: groupLabel(group) }),
      },
      group.name,
    )
    chip.addEventListener('click', () => {
      groups = toggleCollapsed(groups, group.id)
      render()
    })
    chip.addEventListener('contextmenu', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      showGroupMenu(group.id, { x: ev.clientX, y: ev.clientY }, chip)
    })
    chip.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ContextMenu' && !(ev.shiftKey && ev.key === 'F10')) return
      ev.preventDefault()
      showGroupMenu(group.id, chip, chip)
    })
    return chip
  }

  function openMenuFor(id: string, at: MenuAt): void {
    options.switchTo(id)
    showDocMenu(id, at)
  }

  function renderItem(doc: Doc, selected: boolean): HTMLElement {
    const decoration = options.decorate?.(doc) ?? null
    const tab = el(
      'button',
      { class: 'doc-tab', role: 'tab', type: 'button', 'aria-selected': String(selected), title: decoration?.title ?? doc.name },
      decoration?.mark ?? '',
      isDocDirty(doc) ? '● ' : '',
      doc.name,
    )
    tab.addEventListener('click', () => options.switchTo(doc.id))
    // Shift+F10 / the context-menu key on a focused tab opens the same menu as right-click.
    tab.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ContextMenu' && !(ev.shiftKey && ev.key === 'F10')) return
      ev.preventDefault()
      openMenuFor(doc.id, tab)
    })

    const close = el(
      'button',
      { class: 'doc-close', type: 'button', 'aria-label': t('md.closeDoc', { name: doc.name }), title: withKey(t('md.closeTip'), commands.close) },
      icon('close', 12),
    )
    close.addEventListener('click', () => options.close(doc.id))

    const group = groupOf(groups, doc.id)
    const classes = ['doc-item', selected ? 'active' : '', group ? `in-group gc-${group.color}` : ''].filter(Boolean)
    const item = el('span', { class: classes.join(' '), draggable: 'true' }, tab, close)
    item.addEventListener('contextmenu', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      openMenuFor(doc.id, { x: ev.clientX, y: ev.clientY })
    })
    // Middle-click closes, as in a browser.
    item.addEventListener('auxclick', (ev) => {
      if (ev.button !== 1) return
      ev.preventDefault()
      options.close(doc.id)
    })
    return item
  }

  // Right-click on the empty part of the strip: just "New document".
  element.addEventListener('contextmenu', (ev) => {
    ev.preventDefault()
    showMenu([newItem()], { x: ev.clientX, y: ev.clientY })
  })
  element.addEventListener('dblclick', (ev) => {
    if (ev.target === element) options.newDocument()
  })

  enableTabReorder({
    container: element,
    itemSelector: '.doc-item',
    // Indexes count the tabs on screen; a collapsed group hides some of the documents.
    onMove: (from, to) => {
      const order = orderIds()
      const shown = visibleIds(groups, order, options.getSet().activeId)
      const moved = shown[from]
      if (moved === undefined) return
      const after = moveItem(shown, from, to)
      options.move(moved, indexBefore(order, moved, after[after.indexOf(moved) + 1] ?? null))
      groups = regroupMoved(groups, orderIds(), moved)
      render()
    },
  })

  function render(): void {
    const addBtn = el(
      'button',
      { class: 'doc-add', type: 'button', 'aria-label': t('md.newDoc'), title: withKey(t('md.newDoc'), commands.newDoc) },
      icon('plus', 14),
    )
    addBtn.addEventListener('click', () => options.newDocument())
    const { docs, activeId } = options.getSet()
    element.setAttribute('aria-label', t('md.docsAria'))
    groups = prune(groups, docs.map((d) => d.id))
    const shown = new Set(visibleIds(groups, docs.map((d) => d.id), activeId))
    const drawn = new Set<string>()
    const nodes: HTMLElement[] = []
    for (const doc of docs) {
      const group = groupOf(groups, doc.id)
      if (group && !drawn.has(group.id)) {
        drawn.add(group.id)
        nodes.push(renderChip(group))
      }
      if (shown.has(doc.id)) nodes.push(renderItem(doc, doc.id === activeId))
    }
    element.replaceChildren(...nodes, addBtn)
    // Keep the active tab visible when the strip overflows.
    element.querySelector('.doc-item.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }

  return { element, render }
}
