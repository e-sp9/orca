// How PodChat reads a usage window: the share shown (never 100 before the limit, never 0 once any
// is used), its tone (残りわずか from 80%, 上限到達 at 100%), its words, and what the list's usage
// button says about all of them. Pure, so the rules are tested without a screen.
import type {
  PodUsageGroupId,
  PodUsageIssue,
  PodUsageProvider,
  PodUsageProviderId,
  PodUsageRefreshOutcome,
  PodUsageSnapshot,
  PodUsageWindow
} from './pod-usage-model'
import { POD_USAGE_UPDATE_PENDING, podUsageResetPassed, podUsageResetText } from './pod-usage-time'

/** From this share used (as shown), a window has little left: 残り 20% 以下. */
export const POD_USAGE_WARNING_PERCENT = 80

export const POD_USAGE_PROVIDER_NAMES: Record<PodUsageProviderId, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini'
}

/** A group's small heading; `main` has none. */
export const POD_USAGE_GROUP_NAMES: Record<PodUsageGroupId, string | null> = {
  main: null,
  'gemini-models': 'Gemini モデル',
  'third-party': 'Claude・GPT 枠',
  other: 'その他の枠'
}

export type PodUsageTone = 'normal' | 'warning' | 'limit'

/** The share shown: 100 only at the limit, at least 1 once anything is used. */
export function podUsageShownPercent(usedPercent: number): number {
  if (!Number.isFinite(usedPercent) || usedPercent <= 0) {
    return 0
  }
  if (usedPercent >= 100) {
    return 100
  }
  return Math.min(99, Math.max(1, Math.round(usedPercent)))
}

/** Goes by the shown share, so the number and its colour always agree. */
export function podUsageTone(usedPercent: number): PodUsageTone {
  const shown = podUsageShownPercent(usedPercent)
  return shown >= 100 ? 'limit' : shown >= POD_USAGE_WARNING_PERCENT ? 'warning' : 'normal'
}

/** A length the host reported that PodChat has no name for: `3時間`, `1日`, `期間不明`. */
export function podUsageLengthLabel(windowMinutes: number): string {
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0) {
    return '期間不明'
  }
  if (windowMinutes === 300) {
    return '5時間'
  }
  if (windowMinutes === 10_080) {
    return '週次'
  }
  if (windowMinutes % 1440 === 0) {
    return `${windowMinutes / 1440}日`
  }
  if (windowMinutes % 60 === 0) {
    return `${windowMinutes / 60}時間`
  }
  return `${windowMinutes}分`
}

export function podUsageWindowLabel(
  window: Pick<PodUsageWindow, 'kind' | 'windowMinutes'>
): string {
  switch (window.kind) {
    case 'five-hour':
      return '5時間'
    case 'weekly':
      return '週次'
    case 'fable-weekly':
      return 'Fable（週次）'
    case 'other':
      return podUsageLengthLabel(window.windowMinutes)
  }
}

/** The windows that stop work at their limit: every Claude and ChatGPT window, Gemini's own. */
export function podUsageMainLine(groupId: PodUsageGroupId): boolean {
  return groupId === 'main' || groupId === 'gemini-models'
}

export type PodUsageLimitHit = { provider: PodUsageProviderId; name: string }

export type PodUsageAlert = {
  /** `limit`: a main-line window is used up; `warning`: some window has 残り 20% 以下. */
  level: 'none' | 'warning' | 'limit'
  /** Each window with little left (or a side window used up), keyed with its tone. */
  warnings: readonly string[]
  limits: readonly PodUsageLimitHit[]
}

export const POD_USAGE_NO_ALERT: PodUsageAlert = { level: 'none', warnings: [], limits: [] }

function hitName(provider: PodUsageProviderId, groupId: PodUsageGroupId, window: PodUsageWindow) {
  const group = POD_USAGE_GROUP_NAMES[groupId]
  return `${POD_USAGE_PROVIDER_NAMES[provider]} の ${group ? `${group}・` : ''}${podUsageWindowLabel(window)}枠`
}

/** Whose window a seen mark is about: the provider, and the login in use where it is known, so a
 *  switch never leaves the last login's seen marks hiding the new one's warning. */
function seenOwner(provider: PodUsageProvider): string {
  return provider.activeMark ? `${provider.id}@${provider.activeMark}` : provider.id
}

/**
 * What the usage button marks (the login in use of each provider; the others show in the sheet
 * only, as one running low stops no work). Only readings that stand count: a provider loading, not set up or
 * failed with nothing to show counts for nothing, and a window whose reset time passed waits for
 * the host's next reading.
 */
export function podUsageAlert(usage: PodUsageSnapshot | null, now: number): PodUsageAlert {
  if (!usage) {
    return POD_USAGE_NO_ALERT
  }
  const warnings: string[] = []
  const limits: PodUsageLimitHit[] = []
  for (const provider of usage.providers) {
    if (provider.state !== 'ready') {
      continue
    }
    for (const group of provider.groups) {
      for (const window of group.windows) {
        if (podUsageResetPassed(window.resetsAt, now)) {
          continue
        }
        const tone = podUsageTone(window.usedPercent)
        if (tone === 'limit' && podUsageMainLine(group.id)) {
          limits.push({ provider: provider.id, name: hitName(provider.id, group.id, window) })
        } else if (tone !== 'normal') {
          warnings.push(`${seenOwner(provider)}:${window.id}:${tone}`)
        }
      }
    }
  }
  return {
    level: limits.length > 0 ? 'limit' : warnings.length > 0 ? 'warning' : 'none',
    warnings,
    limits
  }
}

/** The button's dot: red until a main-line window recovers, orange until the sheet was seen. */
export function podUsageDot(
  alert: PodUsageAlert,
  seen: ReadonlySet<string>
): 'none' | 'warning' | 'limit' {
  if (alert.level === 'limit') {
    return 'limit'
  }
  return alert.warnings.some((key) => !seen.has(key)) ? 'warning' : 'none'
}

export function podUsageButtonLabel(alert: PodUsageAlert): string {
  const base = '使用量とリミット'
  if (alert.limits.length > 0) {
    const shown = alert.limits.slice(0, 2).map((hit) => hit.name)
    const more = alert.limits.length - shown.length
    return `${base}。${shown.join('、')}${more > 0 ? `ほか ${more} 件` : ''}が上限に達しています`
  }
  if (alert.warnings.length > 0) {
    return `${base}。残りわずかな枠が ${alert.warnings.length} 件あります`
  }
  return base
}

export type PodUsageRowView = {
  label: string
  reset: string
  /** The whole row as one thing a screen reader says. */
  speech: string
} & (
  | { awaitingUpdate: true }
  | { awaitingUpdate: false; shown: number; remaining: number; tone: PodUsageTone }
)

export function podUsageRowView(
  provider: PodUsageProviderId,
  groupId: PodUsageGroupId,
  window: PodUsageWindow,
  now: number
): PodUsageRowView {
  const shown = podUsageShownPercent(window.usedPercent)
  const tone = podUsageTone(window.usedPercent)
  const reset = podUsageResetText(window.resetsAt, window.usedPercent, now, tone === 'limit')
  const label = podUsageWindowLabel(window)
  const group = POD_USAGE_GROUP_NAMES[groupId]
  const name = `${POD_USAGE_PROVIDER_NAMES[provider]}、${group ? `${group}、` : ''}${label}。`
  if (reset.passed) {
    return {
      label,
      awaitingUpdate: true,
      reset: POD_USAGE_UPDATE_PENDING,
      speech: `${name}${POD_USAGE_UPDATE_PENDING}`
    }
  }
  const toneWord = tone === 'limit' ? '、上限到達' : tone === 'warning' ? '、残りわずか' : ''
  return {
    label,
    awaitingUpdate: false,
    shown,
    remaining: 100 - shown,
    tone,
    reset: reset.text,
    speech: `${name}${shown}パーセント使用、残り${100 - shown}パーセント${toneWord}。${reset.speech}`
  }
}

export const POD_USAGE_ISSUE_TEXT: Record<PodUsageIssue, string> = {
  'sign-in': 'サインインし直す必要があります。ホスト側で確認してください',
  waiting: '次にこのアカウントが動くと更新されます',
  'no-plan': 'このアカウントには対象のプランがありません',
  busy: '提供元が混み合っています。しばらくすると自動で再取得します',
  network: '提供元に接続できませんでした',
  unknown: '使用量を取得できませんでした'
}

type RefreshFailure = Extract<PodUsageRefreshOutcome, { status: 'failed' }>['reason']

export const POD_USAGE_REFRESH_FAILURE_TEXT: Record<RefreshFailure, string> = {
  offline: 'ホストに接続できないため更新できません',
  'connection-changed': 'ホストとの接続が変わったため更新できませんでした',
  timeout: '更新に時間がかかっています。しばらくすると反映されます',
  refused: '使用量を更新できませんでした',
  unsupported: 'このホストでは使用量を更新できません',
  unreadable: '使用量を更新できませんでした',
  cooldown: '少し待ってからお試しください',
  busy: 'アカウントの切り替えが終わってから更新してください'
}

/** The oldest reading among those shown: the footer never makes them look newer than they are. */
export function podUsageOldestUpdate(usage: PodUsageSnapshot | null): number | null {
  let oldest: number | null = null
  for (const provider of usage?.providers ?? []) {
    if (provider.groups.length > 0 && provider.updatedAt !== null) {
      oldest = oldest === null ? provider.updatedAt : Math.min(oldest, provider.updatedAt)
    }
  }
  return oldest
}

export function podUsageProvider(
  usage: PodUsageSnapshot | null,
  id: PodUsageProviderId
): PodUsageProvider | null {
  return usage?.providers.find((provider) => provider.id === id) ?? null
}
