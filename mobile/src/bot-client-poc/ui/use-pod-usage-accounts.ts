// The usage sheet's hold on its logins: the one row open (across every provider), the question
// asked before a switch, and the switch itself. The question remembers the list it was asked about:
// when the PC changes who is in use or who is listed, it is withdrawn rather than answered on old
// ground. Esc and Android's back withdraw it before they close the sheet.
import { useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { podUsageRosterMark, podUsageSwitchQuestion } from '../core/pod-usage-accounts'
import type {
  PodUsageAccount,
  PodUsageProvider,
  PodUsageProviderId,
  PodUsageState,
  PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import type { PodUsageSwitchView } from './PodUsageAccounts'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

/** Switches to a login: the sheet waits for the outcome to close the row (or keep it open). */
export type PodUsageSheetSwitch = (
  provider: PodUsageProviderId,
  accountKey: string
) => Promise<PodUsageSwitchOutcome>

/** What the sheet keeps of its logins: the row open, and the question asked (with the list it was
 *  asked about, so a change on the PC withdraws it). */
type AccountsUi = {
  open: { provider: PodUsageProviderId; key: string } | null
  confirm: { provider: PodUsageProviderId; key: string; mark: string } | null
}

export type PodUsageAccountsControl = {
  ui: AccountsUi
  view: (provider: PodUsageProviderId) => PodUsageSwitchView
  toggle: (provider: PodUsageProviderId, key: string) => void
  ask: (provider: PodUsageProvider, account: PodUsageAccount) => void
  cancel: () => void
  confirm: (provider: PodUsageProviderId, account: PodUsageAccount) => void
}

/** The sheet's logins: which row is open, the question asked, and the switch it sends. */
export function usePodUsageAccounts(props: {
  state: PodUsageState
  connected: boolean
  onSwitch?: PodUsageSheetSwitch
  /** After a switch the host took. */
  onSwitched?: (provider: PodUsageProviderId) => void
}): PodUsageAccountsControl {
  const [ui, setUi] = useState<AccountsUi>({ open: null, confirm: null })
  const { state } = props
  const asking =
    ui.confirm !== null &&
    state.switching === null &&
    ui.confirm.mark ===
      podUsageRosterMark(
        state.usage?.providers.find((provider) => provider.id === ui.confirm?.provider)?.accounts
      )
  // Esc and Android's back withdraw the question before they close the sheet.
  usePodDismiss(asking ? () => setUi((now) => ({ ...now, confirm: null })) : null, POD_LAYER.sheet)
  const offline = !props.connected || !state.live
  return {
    ui,
    view: (provider) => ({
      ready:
        !offline &&
        props.onSwitch !== undefined &&
        state.switching === null &&
        !state.refresh.running,
      offline: offline || props.onSwitch === undefined,
      switchingKey: state.switching?.provider === provider ? state.switching.accountKey : null
    }),
    toggle: (provider, key) =>
      setUi((now) => ({
        open: now.open?.provider === provider && now.open.key === key ? null : { provider, key },
        confirm: null
      })),
    ask: (provider, account) => {
      setUi({
        open: { provider: provider.id, key: account.key },
        confirm: {
          provider: provider.id,
          key: account.key,
          mark: podUsageRosterMark(provider.accounts)
        }
      })
      AccessibilityInfo.announceForAccessibility(podUsageSwitchQuestion(provider.id, account.name))
    },
    cancel: () => setUi((now) => ({ ...now, confirm: null })),
    confirm: (provider, account) => {
      void props.onSwitch?.(provider, account.key).then((outcome) => {
        setUi((now) => ({
          open: outcome.status === 'ok' ? null : now.open,
          confirm: null
        }))
        if (outcome.status === 'ok') {
          props.onSwitched?.(provider)
        }
      })
    }
  }
}
