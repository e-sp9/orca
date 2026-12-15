// What a bot's profile screen and the sheets say in words, kept pure so the wording is tested
// without a renderer: the bot's state, the host link, the theme in use, and a chat's one-line preview.
import { profileJa } from '../locales/pod-profile-ja'
import type { PodBot, PodHostLink } from './pod-chat-model'

export type PodBotStatus =
  | { kind: 'needs-you'; count: number }
  | { kind: 'working' }
  /** Its chats are quiet, but workers it started are at work. */
  | { kind: 'workers'; count: number }
  | { kind: 'paused' }
  | { kind: 'idle' }
  /** The host didn't say whether a chat of the bot is replying. */
  | { kind: 'unknown' }

/** What waits on you comes first, then work in hand (its own reply, then its workers'); a paused
 *  bot says so before "idle". */
export function podBotStatus(
  bot: Pick<PodBot, 'needsYou' | 'working' | 'paused' | 'runningWorkerCount'>
): PodBotStatus {
  if (bot.needsYou > 0) {
    return { kind: 'needs-you', count: bot.needsYou }
  }
  if (bot.working === true) {
    return { kind: 'working' }
  }
  const workers = bot.runningWorkerCount ?? 0
  if (workers > 0) {
    return { kind: 'workers', count: workers }
  }
  if (bot.paused) {
    return { kind: 'paused' }
  }
  return bot.working === null ? { kind: 'unknown' } : { kind: 'idle' }
}

export function podBotStatusLabel(status: PodBotStatus): string {
  switch (status.kind) {
    case 'needs-you':
      return `Needs you ${status.count} 件`
    case 'working':
      return '取り組み中'
    case 'workers':
      return `ワーカー ${status.count} 件実行中`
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
  { choice: 'system', label: profileJa.system },
  { choice: 'light', label: profileJa.light },
  { choice: 'dark', label: profileJa.dark }
]

export function podThemeChoice(mode: 'light' | 'dark', followingSystem: boolean): PodThemeChoice {
  return followingSystem ? 'system' : mode
}
