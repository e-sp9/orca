// The host's AI usage for the shell: listened to only while PodChat is in front and the host is
// connected (the host keeps reading usage for as long as anything listens), the last reading kept
// across a gap, and what the list's usage button marks. Its orange dot goes once the sheet was
// opened and comes back when another window runs low (or the same window of another login, once a
// switch puts it in use); the red one stays until the window recovers. A switch from the sheet is
// told in a toast and to a screen reader, in PodChat's words.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodHostLink } from '../core/pod-chat-model'
import {
  POD_USAGE_REFRESH_FAILURE_TEXT,
  podUsageAlert,
  podUsageButtonLabel,
  podUsageDot,
  type PodUsageAlert
} from '../core/pod-usage'
import { POD_USAGE_SWITCH_FAILURE_TEXT, podUsageSwitchedText } from '../core/pod-usage-accounts'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageRefreshOutcome,
  type PodUsageState
} from '../core/pod-usage-model'
import type { PodUsageSheetData } from './PodChatSheets'
import { podPressOrigin, type PodFocusTarget } from './PodOverlay'
import type { PodTalkListUsage } from './PodTalkListTop'
import type { PodUsageSheetSwitch } from './use-pod-usage-accounts'

export type PodUsageHandle = {
  /** The host tells its usage: the list's button and the chat menu's row show. */
  supported: boolean
  connected: boolean
  state: PodUsageState
  alert: PodUsageAlert
  dot: 'none' | 'warning' | 'limit'
  /** What a screen reader says for the list's button. */
  label: string
  /** The sheet is shown: what runs low now stops marking the button. */
  markSeen: () => void
  refresh: () => Promise<PodUsageRefreshOutcome>
}

const NOTHING_SEEN: ReadonlySet<string> = new Set()
const UNSUPPORTED: PodUsageRefreshOutcome = { status: 'failed', reason: 'unsupported' }

/** Whether PodChat is in front, as the system tells it. */
function usePodForeground(): boolean {
  const [foreground, setForeground] = useState(() => AppState.currentState === 'active')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) =>
      setForeground(next === 'active')
    )
    return () => subscription.remove()
  }, [])
  return foreground
}

export function usePodUsage(facade: PodChatFacade, host: PodHostLink, now: number): PodUsageHandle {
  const supported = facade.subscribeUsage !== undefined
  const connected = host.state === 'connected'
  const foreground = usePodForeground()
  const listening = supported && connected && foreground
  const [state, setState] = useState<PodUsageState>(POD_USAGE_EMPTY_STATE)
  const [seen, setSeen] = useState<ReadonlySet<string>>(NOTHING_SEEN)

  useEffect(() => {
    if (!listening) {
      return
    }
    return facade.subscribeUsage?.((next) => {
      setState(next)
      // A window that no longer runs low is forgotten, so running low again marks it anew.
      const low = new Set(podUsageAlert(next.usage, Date.now()).warnings)
      setSeen((previous) => {
        const kept = [...previous].filter((key) => low.has(key))
        return kept.length === previous.size ? previous : new Set(kept)
      })
    })
  }, [facade, listening])

  const alert = useMemo(
    () => (connected ? podUsageAlert(state.usage, now) : podUsageAlert(null, now)),
    [connected, state.usage, now]
  )
  const markSeen = useCallback(() => setSeen(new Set(alert.warnings)), [alert])
  const refresh = useCallback(
    () => facade.refreshUsage?.() ?? Promise.resolve(UNSUPPORTED),
    [facade]
  )
  return {
    supported,
    connected,
    state,
    alert,
    dot: podUsageDot(alert, seen),
    label: podUsageButtonLabel(alert),
    markSeen,
    refresh
  }
}

/** The shell's three ways to usage: the list's button, the chat menu's row and the sheet itself;
 *  null (or absent) each where the host tells no usage. */
export function usePodUsageEntries(args: {
  facade: PodChatFacade
  host: PodHostLink
  now: number
  /** The usage sheet is the one shown. */
  open: boolean
  openSheet: (origin: PodFocusTarget) => void
  closeSheet: () => void
  showToast: (message: string) => void
}): {
  list: PodTalkListUsage | null
  openFromMenu: ((origin: PodFocusTarget) => void) | undefined
  sheet: PodUsageSheetData | null
} {
  const usage = usePodUsage(args.facade, args.host, args.now)
  if (!usage.supported) {
    return { list: null, openFromMenu: undefined, sheet: null }
  }
  const openFromMenu = (origin: PodFocusTarget) => {
    usage.markSeen()
    args.openSheet(origin)
    // Other logins unread or a few minutes old are read again, quietly (at most once a minute).
    args.facade.readStaleUsage?.()
  }
  const facadeSwitch = args.facade.switchUsageAccount?.bind(args.facade)
  const onSwitch: PodUsageSheetSwitch | undefined = facadeSwitch
    ? async (provider, accountKey, revision) => {
        const outcome = await facadeSwitch(provider, accountKey, revision)
        if (outcome.status === 'ok') {
          const done = podUsageSwitchedText(provider)
          args.showToast(done)
          AccessibilityInfo.announceForAccessibility(done)
        } else {
          args.showToast(POD_USAGE_SWITCH_FAILURE_TEXT[outcome.reason])
        }
        return outcome
      }
    : undefined
  return {
    list: {
      dot: usage.dot,
      label: usage.label,
      open: args.open,
      onOpen: (event) => openFromMenu(podPressOrigin(event))
    },
    openFromMenu,
    sheet: {
      state: usage.state,
      connected: usage.connected,
      onSwitch,
      onRefresh: () => {
        void usage.refresh().then((outcome) => {
          if (outcome.status === 'ok') {
            AccessibilityInfo.announceForAccessibility('使用量を更新しました')
          } else {
            args.showToast(POD_USAGE_REFRESH_FAILURE_TEXT[outcome.reason])
          }
        })
      },
      onClose: () => {
        usage.markSeen()
        args.closeSheet()
      }
    }
  }
}
