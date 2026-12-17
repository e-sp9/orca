// When a usage window resets, and when its reading was taken, in Japanese on the phone's own clock
// (24-hour). Worked out from the host's epoch times only: the host's own reset wording is in its
// language and time zone, so it is never shown.
import { podValidTime } from './pod-time'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const

/** A reading older than this may no longer be true. */
export const POD_USAGE_STALE_MS = 30 * MINUTE
export const POD_USAGE_UPDATE_PENDING = '更新待ち'

export function podUsageResetPassed(resetsAt: number | null, now: number): boolean {
  const at = podValidTime(resetsAt)
  return at !== null && at <= now
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function clock(at: Date): string {
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`
}

function spokenClock(at: Date): string {
  return `${at.getHours()}時${at.getMinutes()}分`
}

/** Whole local days from `now`'s date to `at`'s, across a daylight-saving change too. */
function dayGap(at: Date, now: Date): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(at.getFullYear(), at.getMonth(), at.getDate())
  return Math.round((end.getTime() - start.getTime()) / DAY)
}

function untilWords(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / MINUTE))
  if (minutes < 60) {
    return `${minutes}分`
  }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`
}

export type PodUsageResetText = {
  /** What the row shows. */
  text: string
  /** The same for a screen reader (hours and minutes in words). */
  speech: string
  /** The reset is past: the reading waits for the host's next one, so it warns no one. */
  passed: boolean
}

/**
 * A window's reset: today with what is left (`15:09 リセット（あと 2時間29分）`), tomorrow, a
 * weekday within the week, or a date. A window at its limit says when it 回復 instead.
 */
export function podUsageResetText(
  resetsAt: number | null,
  usedPercent: number,
  now: number,
  atLimit: boolean
): PodUsageResetText {
  const at = podValidTime(resetsAt)
  if (at === null) {
    return usedPercent <= 0
      ? { text: '未使用（開始後に計測）', speech: '未使用、開始後に計測', passed: false }
      : { text: 'リセット時刻未定', speech: 'リセット時刻未定', passed: false }
  }
  if (podUsageResetPassed(at, now)) {
    return {
      text: `リセット時刻経過（${POD_USAGE_UPDATE_PENDING}）`,
      speech: `リセット時刻経過、${POD_USAGE_UPDATE_PENDING}`,
      passed: true
    }
  }
  const when = new Date(at)
  const verb = atLimit ? 'に回復' : 'リセット'
  const spokenVerb = atLimit ? 'に回復' : 'にリセット'
  const gap = dayGap(when, new Date(now))
  if (gap <= 0) {
    const left = untilWords(at - now)
    return {
      text: `${clock(when)} ${verb}（あと ${left}）`,
      speech: `${spokenClock(when)}${spokenVerb}、あと${left}`,
      passed: false
    }
  }
  if (gap === 1) {
    return {
      text: `明日 ${clock(when)} ${verb}`,
      speech: `明日${spokenClock(when)}${spokenVerb}`,
      passed: false
    }
  }
  const weekday = WEEKDAYS[when.getDay()]
  if (gap < 7) {
    return {
      text: `${weekday}曜 ${clock(when)} ${verb}`,
      speech: `${weekday}曜${spokenClock(when)}${spokenVerb}`,
      passed: false
    }
  }
  const date = `${when.getMonth() + 1}/${when.getDate()}`
  return {
    text: `${date}（${weekday}）${clock(when)} ${verb}`,
    speech: `${when.getMonth() + 1}月${when.getDate()}日${weekday}曜${spokenClock(when)}${spokenVerb}`,
    passed: false
  }
}

/** `M/D HH:mm`, or just `HH:mm` on the same day. */
export function podUsageClock(at: number, now: number): string {
  const when = new Date(at)
  return dayGap(when, new Date(now)) === 0
    ? clock(when)
    : `${when.getMonth() + 1}/${when.getDate()} ${clock(when)}`
}

/** A credit's expiry date as the note under ChatGPT says it. */
export function podUsageDate(at: number): string {
  const when = new Date(at)
  return `${when.getMonth() + 1}/${when.getDate()}`
}

export type PodUsageUpdatedText = { text: string; stale: boolean }

/**
 * How long ago the oldest shown reading was taken: たった今, minutes, hours, then a date and time.
 * A host clock ahead of the phone's reads as the time itself, never as a negative age.
 */
export function podUsageUpdatedText(updatedAt: number | null, now: number): PodUsageUpdatedText {
  const at = podValidTime(updatedAt)
  if (at === null || at <= 0) {
    return { text: '更新履歴なし', stale: false }
  }
  const age = now - at
  const stale = age > POD_USAGE_STALE_MS
  if (age < -5 * MINUTE || age >= DAY) {
    return { text: `${podUsageClock(at, now)} に更新`, stale }
  }
  if (age < MINUTE) {
    return { text: 'たった今更新', stale }
  }
  if (age < HOUR) {
    return { text: `${Math.floor(age / MINUTE)}分前に更新`, stale }
  }
  return { text: `${Math.floor(age / HOUR)}時間前に更新`, stale }
}
