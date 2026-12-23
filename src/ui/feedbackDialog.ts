import {
  buildFeedbackPayload,
  FEEDBACK_MAX,
  FEEDBACK_NAME_MAX,
  githubIssueUrl,
  isHttpsEndpoint,
  sendFeedback,
  type FeedbackKind,
  type FeedbackPlatform,
} from '../lib/feedback'
import { localized, t, type MessageKey } from '../lib/i18n'
import { el } from './dom'
import { icon, iconButton } from './icons'

export interface FeedbackDialogOptions {
  readonly version: string
  readonly repoUrl: string
  readonly kofiUrl: string
  /** Apps Script web app URL (apps-script/Feedback.gs). Empty: the form falls back to a GitHub issue. */
  readonly endpoint: string
  readonly qrSrc: string
  readonly platform: FeedbackPlatform
}

export interface FeedbackDialog {
  readonly open: () => void
}

const SEND_COOLDOWN_MS = 30_000 // one message per 30 s after a success
const RETRY_COOLDOWN_MS = 5_000 // and a short wait before retrying after a failure

function externalLink(href: string, iconName: 'heart' | 'bug', label: () => string): HTMLAnchorElement {
  const text = el('span', { class: 'btn-label' })
  const link = el('a', { class: 'btn with-icon fb-link', href, target: '_blank', rel: 'noopener noreferrer' }, icon(iconName), text)
  localized(() => {
    text.textContent = label()
  })
  return link
}

function supportBlock(options: FeedbackDialogOptions): HTMLElement {
  const heading = el('h3')
  const qr = el('img', { class: 'fb-qr', src: options.qrSrc, alt: '' })
  const note = el('p', { class: 'fb-note' })
  const qrBox = el('div', { class: 'fb-qr-box' }, qr, note)
  // Hidden unless the picture really loads (it is optional in a custom build).
  qrBox.hidden = true
  qr.addEventListener('load', () => (qrBox.hidden = false))
  qr.addEventListener('error', () => (qrBox.hidden = true))
  localized(() => {
    heading.textContent = t('fb.support')
    qr.alt = t('fb.qrAlt')
    note.textContent = t('fb.qrNote')
  })
  const links = el(
    'div',
    { class: 'fb-links' },
    externalLink(`${options.repoUrl}/issues`, 'bug', () => t('fb.issues')),
    externalLink(options.kofiUrl, 'heart', () => t('fb.kofi')),
  )
  return el('section', { class: 'fb-support' }, heading, links, qrBox)
}

/** Native <dialog>: focus trapping, Esc to close and the backdrop come for free. */
export function createFeedbackDialog(options: FeedbackDialogOptions): FeedbackDialog {
  const canSend = isHttpsEndpoint(options.endpoint)
  let dialog: HTMLDialogElement | null = null

  const build = (): HTMLDialogElement => {
    const title = el('h2', { id: 'fb-title' })
    const close = iconButton('close', () => t('fb.close'), { variant: 'ghost cl-close', shortcut: 'Esc' })

    const kind = el('select', { id: 'fb-kind', class: 'fb-field' })
    const kindLabel = el('label', { for: 'fb-kind' })
    const kinds: readonly FeedbackKind[] = ['bug', 'idea']
    const kindOptions = kinds.map((value) => el('option', { value }))
    kind.append(...kindOptions)
    const name = el('input', { class: 'fb-field', type: 'text', maxlength: String(FEEDBACK_NAME_MAX), autocomplete: 'name' })
    const message = el('textarea', { class: 'fb-field', rows: '6', maxlength: String(FEEDBACK_MAX), required: '' })
    const trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' })
    const status = el('small', { class: 'fb-status', role: 'status' })
    const note = el('small', { class: 'fb-note' })

    const send = el('button', { class: 'btn primary with-icon', type: 'submit' })
    const github = el('button', { class: 'btn with-icon', type: 'button' })
    send.hidden = !canSend

    const currentKind = (): FeedbackKind => (kind.value === 'idea' ? 'idea' : 'bug')
    let statusKey: MessageKey | null = null
    const setStatus = (key: MessageKey | null): void => {
      statusKey = key
      status.textContent = key ? t(key) : ''
    }
    const placeholder = (): string => (currentKind() === 'bug' ? t('fb.msg.bug') : t('fb.msg.idea'))

    const form = el(
      'form',
      { class: 'fb-form' },
      kindLabel,
      kind,
      name,
      message,
      trap,
      el('div', { class: 'fb-row' }, status, el('div', { class: 'fb-actions' }, github, send)),
      note,
    )

    localized(() => {
      title.textContent = t('fb.title')
      kindLabel.textContent = t('fb.kind')
      kindOptions.forEach((option, i) => (option.textContent = t(i === 0 ? 'fb.kind.bug' : 'fb.kind.idea')))
      name.placeholder = t('fb.name')
      message.placeholder = placeholder()
      send.replaceChildren(icon('send'), el('span', { class: 'btn-label' }, t('fb.send')))
      github.replaceChildren(icon('externalLink'), el('span', { class: 'btn-label' }, t('fb.github')))
      note.textContent = canSend ? t('fb.note') : t('fb.noteGithub')
      status.textContent = statusKey ? t(statusKey) : ''
    })
    kind.addEventListener('change', () => (message.placeholder = placeholder()))

    const input = () => ({
      kind: currentKind(),
      name: name.value,
      message: message.value,
      platform: options.platform,
      version: options.version,
      website: trap.value,
    })

    github.addEventListener('click', () => {
      if (!message.value.trim()) return setStatus('fb.empty')
      window.open(githubIssueUrl(options.repoUrl, input()), '_blank', 'noopener,noreferrer')
    })

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault()
      const payload = buildFeedbackPayload(input())
      if (!payload) return setStatus('fb.empty')
      send.disabled = true
      setStatus('fb.sending')
      try {
        await sendFeedback(options.endpoint, payload)
        message.value = ''
        setStatus('fb.sent')
        window.setTimeout(() => (send.disabled = false), SEND_COOLDOWN_MS)
      } catch {
        setStatus('fb.failed')
        window.setTimeout(() => (send.disabled = false), RETRY_COOLDOWN_MS)
      }
    })

    const box = el(
      'dialog',
      { class: 'changelog feedback', 'aria-labelledby': 'fb-title' },
      el('header', { class: 'cl-head' }, title, close),
      el('div', { class: 'cl-body fb-body' }, form, supportBlock(options)),
    )
    close.addEventListener('click', () => box.close())
    box.addEventListener('click', (ev) => {
      if (ev.target === box) box.close()
    })
    document.body.append(box)
    return box
  }

  return {
    open: () => {
      dialog ??= build()
      if (!dialog.open) dialog.showModal()
    },
  }
}
