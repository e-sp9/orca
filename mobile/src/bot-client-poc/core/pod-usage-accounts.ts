// How the usage sheet words another login: its one-line summary under its name (each window's share
// used, 残りわずか / 上限到達 beside the ones running low, the time of a kept reading), what its
// opened row says, the question before a switch and what is said after it. Pure, so the rules are
// tested without a screen; every word here is PodChat's own.
import {
  POD_USAGE_ISSUE_TEXT,
  POD_USAGE_PROVIDER_NAMES,
  podUsageMainLine,
  podUsageShownPercent,
  podUsageTone,
  podUsageWindowLabel,
  type PodUsageTone
} from './pod-usage'
import type {
  PodUsageAccount,
  PodUsageAccountList,
  PodUsageProviderId,
  PodUsageReadingView,
  PodUsageSnapshot,
  PodUsageSwitchOutcome,
  PodUsageWindow
} from './pod-usage-model'
import {
  POD_USAGE_STALE_MS,
  POD_USAGE_UPDATE_PENDING,
  podUsageClock,
  podUsageResetPassed
} from './pod-usage-time'

/** A part of a summary; a long summary wraps between parts, never inside one. `quiet`: a state or
 *  a time, quieter than a window's share. */
export type PodUsageSummaryPart = { text: string; tone: PodUsageTone | 'quiet' }

export type PodUsageAccountSummary = {
  parts: readonly PodUsageSummaryPart[]
  /** The same for a screen reader. */
  speech: string
}

export const POD_USAGE_UNREAD_SUMMARY = '未取得（次に動くと更新）'
export const POD_USAGE_UNREAD_DETAIL = 'このアカウントが次に動くと使用量が更新されます'
export const POD_USAGE_SIGN_IN_SUMMARY = 'サインインが必要です'
export const POD_USAGE_SIGN_IN_DETAIL = '接続先の PC でサインインし直すと選べます'
export const POD_USAGE_OFFLINE_SWITCH = '接続すると切り替えられます'
/** The host's list is being read again: a switch waits until it is. */
export const POD_USAGE_HELD_SWITCH = 'アカウントの一覧を確認しています'
/** The read that would settle a held list failed: 今すぐ更新 reads it again. */
export const POD_USAGE_HELD_FAILED_SWITCH =
  'アカウントの一覧を確認できませんでした。今すぐ更新で再試行できます'
export const POD_USAGE_SAME_NAME_SUMMARY = '同じ名前のアカウントがあります'
export const POD_USAGE_SAME_NAME_DETAIL = '接続先の PC で名前を付けて区別すると選べます'

function shortLabel(window: PodUsageWindow): string {
  return window.kind === 'fable-weekly' ? 'Fable' : podUsageWindowLabel(window)
}

const TONE_WORDS: Record<PodUsageTone, string> = {
  normal: '',
  warning: '残りわずか',
  limit: '上限到達'
}

/** A login with nothing to show, in a few words. */
function stateWords(reading: PodUsageReadingView): string {
  if (reading.issue === 'waiting' || reading.state === 'unread') {
    return POD_USAGE_UNREAD_SUMMARY
  }
  if (reading.issue === 'sign-in') {
    return POD_USAGE_SIGN_IN_SUMMARY
  }
  switch (reading.state) {
    case 'loading':
      return '読み込み中…'
    case 'ready':
      return '表示できる枠はありません'
    case 'not-set-up':
      return '未設定'
    case 'failed':
      return '取得できません'
  }
}

/** A kept reading says when it was taken: after a failed read, or once it is half an hour old. */
function takenAt(reading: PodUsageReadingView, now: number): string | null {
  const at = reading.updatedAt
  if (at === null || reading.groups.length === 0) {
    return null
  }
  return reading.issue !== null || now - at > POD_USAGE_STALE_MS
    ? `${podUsageClock(at, now)} 時点`
    : null
}

/**
 * A login's line under its name: `5時間 12% 使用 ・ 週次 40% 使用 ・ Fable 8% 使用`, a window
 * running low marked in words, a side window (Gemini's Claude・GPT 枠) only when it runs low.
 */
export function podUsageAccountSummary(
  account: Pick<PodUsageAccount, 'blocked' | 'reading' | 'kind'>,
  now: number
): PodUsageAccountSummary {
  const { reading } = account
  if (account.blocked === 'needs-sign-in') {
    return {
      parts: [{ text: POD_USAGE_SIGN_IN_SUMMARY, tone: 'quiet' }],
      speech: POD_USAGE_SIGN_IN_SUMMARY
    }
  }
  if (account.blocked === 'shared') {
    const words = podUsageSharedText(account.kind)
    return { parts: [{ text: words, tone: 'quiet' }], speech: words }
  }
  if (account.blocked === 'same-name') {
    return {
      parts: [{ text: POD_USAGE_SAME_NAME_SUMMARY, tone: 'quiet' }],
      speech: POD_USAGE_SAME_NAME_SUMMARY
    }
  }
  const parts: PodUsageSummaryPart[] = []
  const speech: string[] = []
  let side: PodUsageTone = 'normal'
  for (const group of reading.groups) {
    for (const window of group.windows) {
      const passed = podUsageResetPassed(window.resetsAt, now)
      const tone = passed ? 'normal' : podUsageTone(window.usedPercent)
      if (!podUsageMainLine(group.id)) {
        if (tone === 'limit' || (tone === 'warning' && side === 'normal')) {
          side = tone
        }
        continue
      }
      const label = shortLabel(window)
      const lead = parts.length > 0 ? '・ ' : ''
      if (passed) {
        parts.push({ text: `${lead}${label} ${POD_USAGE_UPDATE_PENDING}`, tone: 'quiet' })
        speech.push(`${label}、${POD_USAGE_UPDATE_PENDING}`)
        continue
      }
      const shown = podUsageShownPercent(window.usedPercent)
      const toneWord = TONE_WORDS[tone]
      parts.push({ text: `${lead}${label} ${shown}% 使用${toneWord ? ` ${toneWord}` : ''}`, tone })
      speech.push(`${label} ${shown}パーセント使用${toneWord ? `、${toneWord}` : ''}`)
    }
  }
  if (side !== 'normal') {
    parts.push({ text: `${parts.length > 0 ? '・ ' : ''}ほかの枠 ${TONE_WORDS[side]}`, tone: side })
    speech.push(`ほかの枠、${TONE_WORDS[side]}`)
  }
  if (parts.length === 0) {
    const words = stateWords(reading)
    return { parts: [{ text: words, tone: 'quiet' }], speech: words }
  }
  const at = takenAt(reading, now)
  if (at) {
    parts.push({ text: `・ ${at}`, tone: 'quiet' })
    speech.push(at)
  }
  return { parts, speech: speech.join('、') }
}

/** A row that is the same login as another: no numbers of its own, nothing to switch to. */
export function podUsageSharedText(kind: PodUsageAccount['kind']): string {
  return kind === 'saved'
    ? 'システム既定と同じログインです'
    : '使用中のアカウントと同じログインです'
}

/** What an opened row says under its windows (or in their place); null when nothing. */
export function podUsageAccountNote(
  account: Pick<PodUsageAccount, 'blocked' | 'reading' | 'kind'>,
  now: number
): string | null {
  const { reading } = account
  if (account.blocked === 'needs-sign-in') {
    return POD_USAGE_SIGN_IN_DETAIL
  }
  if (account.blocked === 'shared') {
    return podUsageSharedText(account.kind)
  }
  if (account.blocked === 'same-name') {
    return POD_USAGE_SAME_NAME_DETAIL
  }
  if (reading.groups.length === 0) {
    if (reading.issue === 'waiting' || reading.state === 'unread') {
      return POD_USAGE_UNREAD_DETAIL
    }
    return reading.issue ? POD_USAGE_ISSUE_TEXT[reading.issue] : null
  }
  if (!reading.issue) {
    return null
  }
  const at =
    reading.updatedAt === null ? '' : `${podUsageClock(reading.updatedAt, now)} 時点の値です。`
  return `${at}${POD_USAGE_ISSUE_TEXT[reading.issue]}`
}

/**
 * How a login is named where it must be told from the others (a screen reader's row, the question
 * before a switch, its buttons): its name, and its second line too when another login of the list
 * goes by the same name.
 */
export function podUsageAccountTitle(
  account: Pick<PodUsageAccount, 'key' | 'name' | 'detail'>,
  list: readonly Pick<PodUsageAccount, 'key' | 'name'>[]
): string {
  const name = account.name.toLowerCase()
  const twin = list.some((other) => other.key !== account.key && other.name.toLowerCase() === name)
  return twin && account.detail ? `${account.name}（${account.detail}）` : account.name
}

/** The question before a switch: what it changes, where (chats open on the PC from their next
 *  send, and those started from now on), and what it may stop or restart on the PC. `title`: the
 *  login as podUsageAccountTitle names it. */
export function podUsageSwitchQuestion(provider: PodUsageProviderId, title: string): string {
  const name = POD_USAGE_PROVIDER_NAMES[provider]
  const base =
    `この接続先の ${name} を「${title}」に切り替えますか？` +
    `接続先の PC で開いている ${name} のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。`
  if (provider === 'claude') {
    return `${base}PC 側の設定によっては実行中の Claude ターミナルが再起動され、進行中のサインインは中断される場合があります。`
  }
  if (provider === 'gemini') {
    return `${base}PC 側の設定によっては実行中のターミナルが再起動される場合があり、認証の確認が求められることがあります。`
  }
  return `${base}進行中のサインインは中断される場合があります。`
}

/** Said after a switch, in a toast and to a screen reader: no name, as a toast shows outside the
 *  sheet (the sheet's own card already names the login now in use). */
export function podUsageSwitchedText(provider: PodUsageProviderId): string {
  return `${POD_USAGE_PROVIDER_NAMES[provider]} のアカウントを切り替えました`
}

type SwitchFailure = Extract<PodUsageSwitchOutcome, { status: 'failed' }>['reason']

export const POD_USAGE_SWITCH_FAILURE_TEXT: Record<SwitchFailure, string> = {
  offline: 'ホストに接続できないため切り替えられませんでした',
  busy: 'ほかの処理が終わってから切り替えてください',
  gone: 'アカウントの一覧が変わったため切り替えられませんでした',
  'needs-sign-in': POD_USAGE_SIGN_IN_DETAIL,
  refused: '接続先の PC が切り替えを受け付けませんでした',
  unsupported: 'この接続先ではアカウントを切り替えられません',
  'unknown-result': '切り替え結果を確認できませんでした'
}

/** Everything a pending question relies on: who is listed, who is in use, under which names, and
 *  whether each can be picked. The adapter moves a list's revision whenever this changes, and the
 *  question is withdrawn rather than answered on old ground. */
export function podUsageRosterMark(accounts: PodUsageAccountList | null | undefined): string {
  return JSON.stringify([
    accounts?.switchable ?? false,
    (accounts?.list ?? []).map((account) => [
      account.key,
      account.active,
      account.blocked,
      account.name,
      account.detail
    ])
  ])
}

/** Another login's reading older than this is read again when the sheet opens. */
export const POD_USAGE_OTHER_STALE_MS = 5 * 60_000

/** Some provider has another login, one that could be picked, unread or a few minutes old. */
export function podUsageWantsStaleRead(usage: PodUsageSnapshot | null, now: number): boolean {
  return (usage?.providers ?? []).some((provider) =>
    (provider.accounts?.list ?? []).some(
      (account) =>
        !account.active &&
        account.blocked === null &&
        (account.reading.updatedAt === null ||
          now - account.reading.updatedAt > POD_USAGE_OTHER_STALE_MS)
    )
  )
}

/** What a screen reader says for a row: whose it is (`title`, as podUsageAccountTitle names it),
 *  then its summary. */
export function podUsageAccountSpeech(
  provider: PodUsageProviderId,
  account: Pick<PodUsageAccount, 'blocked' | 'reading' | 'kind'>,
  title: string,
  now: number
): string {
  const summary = podUsageAccountSummary(account, now)
  return `${POD_USAGE_PROVIDER_NAMES[provider]}、ほかのアカウント、${title}。${summary.speech}`
}
