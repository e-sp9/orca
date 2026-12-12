// The usage sheet's hold on its logins: the one row open (across every provider), the question
// asked before a switch, and the switch itself. The question remembers the list's revision it was
// asked under: once the list moves (the PC changes who is in use, who is listed, a name, whether a
// login can be picked, or the host's list can't be trusted for a while), it is withdrawn for good
// rather than answered on old ground, even if the list comes back as it was, and the switch names
// that revision so the adapter sends nothing on ground that changed. While the host's list is read
// again (the adapter holds it), nothing is offered and a question asked stays without its
// 切り替える until the list comes back as it was. Esc and Android's back withdraw it before they
// close the sheet.
import { useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import { podUsageAccountTitle, podUsageSwitchQuestion } from '../core/pod-usage-accounts'
import type {
  PodUsageAccount,
  PodUsageAccountList,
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
  accountKey: string,
  revision: number
) => Promise<PodUsageSwitchOutcome>

/** What the sheet keeps of its logins: the row open, and the question asked (with the list's
 *  revision it was asked under). */
type AccountsUi = {
  open: { provider: PodUsageProviderId; key: string } | null
  confirm: { provider: PodUsageProviderId; key: string; revision: number } | null
}

export type PodUsageAccountsControl = {
  ui: AccountsUi
  view: (provider: PodUsageProviderId) => PodUsageSwitchView
  /** The login asked about in this list, while the list is at the revision it was asked under. */
  confirmKey: (provider: PodUsageProviderId, accounts: PodUsageAccountList) => string | null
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
  /** A question was just asked about this login: the sheet brings it into sight. */
  onAsked?: (key: string) => void
  /** After a switch the host took. */
  onSwitched?: (provider: PodUsageProviderId) => void
}): PodUsageAccountsControl {
  const [ui, setUi] = useState<AccountsUi>({ open: null, confirm: null })
  const { state } = props
  const listOf = (provider: PodUsageProviderId) =>
    state.usage?.providers.find((each) => each.id === provider)?.accounts ?? null
  const standing = (accounts: PodUsageAccountList | null) =>
    ui.confirm !== null &&
    accounts !== null &&
    accounts.revision === ui.confirm.revision &&
    accounts.list.some((account) => account.key === ui.confirm?.key)
  const asking =
    ui.confirm !== null && state.switching === null && standing(listOf(ui.confirm.provider))
  // Esc and Android's back withdraw the question before they close the sheet.
  usePodDismiss(asking ? () => setUi((now) => ({ ...now, confirm: null })) : null, POD_LAYER.sheet)
  const offline = !props.connected || !state.live
  return {
    ui,
    view: (provider) => {
      const held = listOf(provider)?.held === true
      const checkFailed = held && listOf(provider)?.checkFailed === true
      return {
        ready:
          !offline &&
          !held &&
          props.onSwitch !== undefined &&
          state.switching === null &&
          !state.refresh.running,
        offline: offline || props.onSwitch === undefined,
        held,
        checkFailed,
        switchingKey: state.switching?.provider === provider ? state.switching.accountKey : null
      }
    },
    confirmKey: (provider, accounts) =>
      ui.confirm?.provider === provider && standing(accounts) ? ui.confirm.key : null,
    toggle: (provider, key) =>
      setUi((now) => ({
        open: now.open?.provider === provider && now.open.key === key ? null : { provider, key },
        confirm: null
      })),
    ask: (provider, account) => {
      const accounts = provider.accounts
      if (!accounts) {
        return
      }
      setUi({
        open: { provider: provider.id, key: account.key },
        confirm: { provider: provider.id, key: account.key, revision: accounts.revision }
      })
      props.onAsked?.(account.key)
      AccessibilityInfo.announceForAccessibility(
        podUsageSwitchQuestion(provider.id, podUsageAccountTitle(account, accounts.list))
      )
    },
    cancel: () => setUi((now) => ({ ...now, confirm: null })),
    confirm: (provider, account) => {
      const asked = ui.confirm
      if (!asked || asked.provider !== provider || asked.key !== account.key) {
        return
      }
      void props.onSwitch?.(provider, account.key, asked.revision).then((outcome) => {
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
