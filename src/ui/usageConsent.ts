import { localized, t } from '../lib/i18n'
import type { UsageReporter } from '../lib/usage'
import { el } from './dom'

/** Checkbox for the Guide & support dialog: the only place to change the choice later. */
export function usageToggle(usage: UsageReporter): HTMLElement {
  const box = el('input', { type: 'checkbox', id: 'usage-toggle' })
  const text = el('span')
  box.checked = usage.consent() === 'on'
  box.addEventListener('change', () => usage.setConsent(box.checked ? 'on' : 'off'))
  localized(() => {
    text.textContent = t('usage.toggle')
  })
  const row = el('label', { class: 'usage-toggle', for: 'usage-toggle' }, box, text)
  row.hidden = !usage.available
  // The banner may have been answered since the dialog was built.
  row.addEventListener('focusin', () => (box.checked = usage.consent() === 'on'))
  return row
}

/**
 * Asks once, on first run. Declining or accepting both hide it for good; nothing is sent
 * before "Share". Does nothing when no stats endpoint is configured.
 */
export function attachUsageConsent(usage: UsageReporter, host: HTMLElement = document.body): void {
  if (!usage.available || usage.consent() !== 'unset') return
  const title = el('strong', { id: 'usage-title' })
  const body = el('p')
  const yes = el('button', { class: 'btn primary', type: 'button' })
  const no = el('button', { class: 'btn', type: 'button' })
  const banner = el('section', { class: 'usage-banner', role: 'region', 'aria-labelledby': 'usage-title' }, title, body, el('div', { class: 'usage-actions' }, no, yes))
  localized(() => {
    title.textContent = t('usage.title')
    body.textContent = t('usage.body')
    yes.textContent = t('usage.yes')
    no.textContent = t('usage.no')
  })
  const answer = (choice: 'on' | 'off'): void => {
    usage.setConsent(choice)
    banner.remove()
  }
  yes.addEventListener('click', () => answer('on'))
  no.addEventListener('click', () => answer('off'))
  host.append(banner)
}
