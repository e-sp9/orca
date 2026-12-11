// How the demo host's bots are arranged where a demo wants pins, groups or dressed avatars to
// look at: generic names only, as the demo's bots themselves.
import type { PodBotGroups } from '../core/pod-bot-groups'
import type { PodAvatarChoice } from '../core/pod-shapes'

/** The demo's pins, in order; a demo takes the first few. */
export const POD_DEMO_PIN_ORDER: readonly string[] = [
  'release',
  'design',
  'research',
  'ops',
  'planner',
  'notes',
  'budget',
  'writer',
  'report'
]

/** What the demo host shows pinned until the person pins or unpins something. */
export const POD_DEMO_PINNED_IDS: readonly string[] = POD_DEMO_PIN_ORDER.slice(0, 3)

/** Four groups: three with bots in them and one still empty; three bots are in no group. */
export function podDemoGroups(collapsed: readonly string[] = []): PodBotGroups {
  return {
    groups: [
      { id: 'demo-work', name: '仕事' },
      { id: 'demo-dev', name: '個人開発' },
      { id: 'demo-money', name: 'お金・経理' },
      { id: 'demo-memo', name: '発信・メモ' }
    ],
    memberOf: new Map([
      ['release', 'demo-work'],
      ['ops', 'demo-work'],
      ['report', 'demo-work'],
      ['planner', 'demo-work'],
      ['design', 'demo-dev'],
      ['research', 'demo-dev'],
      ['triage', 'demo-dev'],
      ['budget', 'demo-money'],
      ['vendor', 'demo-money']
    ]),
    collapsed: [...collapsed]
  }
}

/** A few bots whose look the person picked by hand (one with a desktop picture: its colour only). */
export function podDemoAvatars(): Map<string, PodAvatarChoice> {
  return new Map<string, PodAvatarChoice>([
    ['release', { shape: 'spark', color: '#F2A100' }],
    ['planner', { shape: 'orbit' }],
    ['notes', { color: '#C552E6' }]
  ])
}
