import type { IconName } from '../ui/icons'
import type { MessageKey } from './i18n'

export interface GuideTool {
  /** Tab id, as in TAB_GROUPS. */
  readonly id: string
  readonly icon: IconName
  readonly name: MessageKey
  readonly summary: MessageKey
  /** One bullet per line. */
  readonly points: MessageKey
}

/** What the "Guide & support" dialog lists, in the order of the tool menu. */
export const GUIDE_TOOLS: readonly GuideTool[] = [
  { id: 'markdown', icon: 'fileText', name: 'tab.markdown', summary: 'help.markdown.sum', points: 'help.markdown.pts' },
  { id: 'text', icon: 'notepad', name: 'tab.text', summary: 'help.text.sum', points: 'help.text.pts' },
  { id: 'pdf', icon: 'filePdf', name: 'tab.pdf', summary: 'help.pdf.sum', points: 'help.pdf.pts' },
  { id: 'json', icon: 'braces', name: 'tab.json', summary: 'help.json.sum', points: 'help.json.pts' },
  { id: 'merge', icon: 'gitCompare', name: 'tab.merge', summary: 'help.merge.sum', points: 'help.merge.pts' },
  { id: 'locator', icon: 'crosshair', name: 'tab.locator', summary: 'help.locator.sum', points: 'help.locator.pts' },
  { id: 'curl', icon: 'send', name: 'tab.curl', summary: 'help.curl.sum', points: 'help.curl.pts' },
  { id: 'youtube', icon: 'play', name: 'tab.youtube', summary: 'help.youtube.sum', points: 'help.youtube.pts' },
]

/** Split a multi-line message into its bullets. */
export const guidePoints = (message: string): string[] => message.split('\n').map((line) => line.trim()).filter(Boolean)
