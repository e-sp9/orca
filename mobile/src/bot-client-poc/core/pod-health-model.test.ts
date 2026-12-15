import { expect, it } from 'vitest'
import { healthJa as copy } from '../locales/pod-health-ja'
import { podHealthNote, type PodHealthStatus } from './pod-health-model'

const { results } = copy
const permissions = { weight: true, bodyFat: true, background: true, backgroundSupported: true }
const base: PodHealthStatus = {
  availability: 'available',
  enabled: true,
  permissions,
  webhook: { host: 'hooks.example.org' },
  blocked: false,
  lastRunAt: null,
  lastResult: null,
  lastSentAt: null,
  lastSentCount: 3
}
const lastSentAt = new Date(2026, 0, 5, 7, 3).getTime()
const denied = { ...permissions, weight: false }
const off = { enabled: false, webhook: null, permissions: denied }
const cases: [Partial<PodHealthStatus>, string | null][] = [
  [{ availability: 'unavailable', ...off }, results.unavailable],
  [{ availability: 'install', ...off }, null],
  [{ permissions: denied }, results.no_permission],
  [{ ...off, lastResult: 'no_permission' }, results.no_permission],
  [off, copy.off],
  [{ enabled: false }, copy.offSaved],
  [{ ...off, lastResult: 'reset' }, results.reset],
  [{ webhook: null }, results.no_url],
  [{ blocked: true }, results.rejected],
  [{ blocked: true, lastResult: 'failed' }, results.failed],
  [{ lastResult: 'rejected' }, results.rejected],
  [{ lastResult: 'failed' }, results.failed],
  [{ lastResult: 'no_url' }, results.no_url],
  [{ lastResult: 'sent', lastSentAt }, copy.sent('1/5 07:03', 3)],
  [{ lastResult: 'sent' }, null],
  [{ lastResult: 'waiting' }, results.waiting],
  [
    { lastResult: 'waiting', permissions: { ...permissions, background: false } },
    copy.waitingForeground
  ],
  [{ lastResult: 'background_denied' }, null],
  [{ lastResult: 'no_permission' }, null],
  [{ lastResult: 'no_record' }, results.no_record],
  [{ lastResult: 'read_failed' }, results.read_failed],
  [{}, null]
]

it.each(cases)('selects the health note for %j', (changes, expected) => {
  expect(podHealthNote({ ...base, ...changes })).toBe(expected)
})

it.each(['nothing_new', 'network', 'server_error'] as const)(
  'keeps the last send time after %s',
  (lastResult) => {
    expect(podHealthNote({ ...base, lastResult })).toBe(results[lastResult])
    expect(podHealthNote({ ...base, lastResult, lastSentAt })).toBe(
      copy.withSentTime(results[lastResult], '1/5 07:03')
    )
  }
)
