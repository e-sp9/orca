// What a bot's profile screen and the sheets say in words, kept pure so the wording is tested
// without a renderer: the bot's state, the host link, the theme in use, and a chat's one-line preview.
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import type { PodBot, PodHostLink } from './pod-chat-model'

export type PodBotStatus =
  | { kind: 'needs-you'; count: number }
  | { kind: 'working' }
  | { kind: 'paused' }
  | { kind: 'idle' }
  /** The host didn't say whether a chat of the bot is replying. */
  | { kind: 'unknown' }

/** What waits on you comes first, then work in hand; a paused bot says so before "idle". */
export function podBotStatus(bot: Pick<PodBot, 'needsYou' | 'working' | 'paused'>): PodBotStatus {
  if (bot.needsYou > 0) {
    return { kind: 'needs-you', count: bot.needsYou }
  }
  if (bot.working === true) {
    return { kind: 'working' }
  }
  if (bot.paused) {
    return { kind: 'paused' }
  }
  return bot.working === null ? { kind: 'unknown' } : { kind: 'idle' }
}

export function podBotStatusLabel(status: PodBotStatus): string {
  switch (status.kind) {
    case 'needs-you':
      return `要確認 ${status.count} 件`
    case 'working':
      return '取り組み中'
    case 'paused':
      return '一時停止中'
    case 'idle':
      return '待機中'
    case 'unknown':
      return '取得できません'
  }
}

export function podHostStateLabel(state: PodHostLink['state']): string {
  return state === 'connected' ? '接続中' : state === 'connecting' ? '接続処理中' : '切断'
}

export function podHostPathLabel(path: PodHostLink['path']): string {
  switch (path) {
    case 'relay':
      return 'Relay（E2EE）'
    case 'direct':
      return 'Direct（LAN / Tailscale）'
    case 'mock':
      return 'デモ（モック）'
    case 'unknown':
      return '不明'
  }
}

/** The theme PodChat draws in: the system's, or the one picked for PodChat. */
export type PodThemeChoice = 'system' | 'light' | 'dark'

export const POD_THEME_CHOICES: readonly { choice: PodThemeChoice; label: string }[] = [
  { choice: 'system', label: 'システム' },
  { choice: 'light', label: 'ライト' },
  { choice: 'dark', label: 'ダーク' }
]

export function podThemeChoice(mode: 'light' | 'dark', followingSystem: boolean): PodThemeChoice {
  return followingSystem ? 'system' : mode
}

/**
 * A chat's or a bot's last line as plain words for its one muted row line. Hosts already send it
 * plain; this goes over it once more, so a `_mark_` or `**mark**` an older host (or the demo) left
 * in never shows as written.
 */
export function podPreviewLine(preview: string | null | undefined): string | null {
  return preview ? botChatPreviewText(preview) || null : null
}
