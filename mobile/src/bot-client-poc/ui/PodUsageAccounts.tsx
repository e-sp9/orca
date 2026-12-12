// The usage sheet's logins, where a provider has two or more: the card of the one in use names it
// (its name, the email under it, and 使用中 in a frame, never in colour alone), and ほかのアカウント
// lists the others under it. Looking and switching are two different things here: a row shows its
// summary at once, a tap opens its windows and nothing else (it sends nothing to the host), and
// only the button inside an opened row asks, in the same place, before anything is switched.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  POD_USAGE_OFFLINE_SWITCH,
  podUsageAccountNote,
  podUsageAccountSpeech,
  podUsageAccountSummary,
  podUsageSwitchQuestion
} from '../core/pod-usage-accounts'
import { POD_USAGE_PROVIDER_NAMES } from '../core/pod-usage'
import type {
  PodUsageAccount,
  PodUsageAccountList,
  PodUsageProviderId
} from '../core/pod-usage-model'
import { ChevronDownIcon } from './PodIcons'
import { ChevronUpIcon } from './PodMenuIcons'
import { PodGroup } from './PodSettingsGroup'
import { PodUsageGroups, podUsageToneColor } from './PodUsageRows'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

/** The first line of the card of the login in use; on a narrow screen or with large text 使用中
 *  goes under the name, so a long email keeps the whole width. */
export function PodUsageActiveHead({
  provider,
  account,
  stacked
}: {
  provider: PodUsageProviderId
  account: PodUsageAccount
  stacked: boolean
}) {
  const theme = usePodTheme()
  return (
    <View
      testID={`pod-usage-active-${provider}`}
      accessible
      accessibilityLabel={`${POD_USAGE_PROVIDER_NAMES[provider]}、使用中のアカウント、${account.name}${account.detail ? `、${account.detail}` : ''}`}
      style={[styles.activeHead, stacked && styles.activeHeadStacked]}
    >
      <View style={[styles.names, stacked && styles.namesStacked]}>
        <Text style={[styles.name, { color: theme.ink }]}>{account.name}</Text>
        {account.detail ? (
          <Text style={[styles.detail, { color: theme.ink3 }]}>{account.detail}</Text>
        ) : null}
      </View>
      <View style={[styles.inUse, { borderColor: theme.ink2 }]}>
        <Text style={[styles.inUseText, { color: theme.ink2 }]}>使用中</Text>
      </View>
    </View>
  )
}

export type PodUsageSwitchView = {
  /** The phone may send a switch now (connected, live, nothing else on its way). */
  ready: boolean
  /** Not connected, or the stream isn't live: the sheet says so instead of offering a switch. */
  offline: boolean
  /** The login whose switch is on its way, if it is this provider's. */
  switchingKey: string | null
}

function SwitchArea(props: {
  provider: PodUsageProviderId
  account: PodUsageAccount
  switchable: boolean
  view: PodUsageSwitchView
  confirming: boolean
  stacked: boolean
  onAsk: () => void
  onCancel: () => void
  onConfirm: () => void
}) {
  const theme = usePodTheme()
  const { provider, account, view } = props
  const testID = `pod-usage-account-${account.key}`
  if (account.blocked !== null) {
    return null
  }
  if (!props.switchable) {
    return (
      <Text style={[styles.note, { color: theme.ink3 }]}>
        この接続先ではここから切り替えられません
      </Text>
    )
  }
  const switching = view.switchingKey === account.key
  if (view.offline && !switching) {
    return <Text style={[styles.note, { color: theme.ink3 }]}>{POD_USAGE_OFFLINE_SWITCH}</Text>
  }
  if (props.confirming || switching) {
    return (
      <View style={[styles.confirm, { backgroundColor: theme.surfaceSoft }]}>
        <Text testID={`${testID}-question`} style={[styles.question, { color: theme.ink }]}>
          {podUsageSwitchQuestion(provider, account.name)}
        </Text>
        <View
          testID={`${testID}-actions`}
          style={[styles.actions, props.stacked && styles.actionsStacked]}
        >
          <Pressable
            testID={`${testID}-cancel`}
            accessibilityRole="button"
            aria-disabled={switching}
            disabled={switching}
            onPress={props.onCancel}
            style={[
              styles.action,
              { borderColor: theme.borderStrong, backgroundColor: theme.surface },
              switching && styles.disabled
            ]}
          >
            <Text style={[styles.actionText, { color: theme.ink }]}>やめる</Text>
          </Pressable>
          <Pressable
            testID={`${testID}-confirm`}
            accessibilityRole="button"
            accessibilityLabel={
              switching
                ? '切り替え中'
                : `${POD_USAGE_PROVIDER_NAMES[provider]} を ${account.name} に切り替える`
            }
            aria-disabled={switching || !view.ready}
            aria-busy={switching}
            disabled={switching || !view.ready}
            onPress={props.onConfirm}
            style={[
              styles.action,
              { borderColor: theme.ink, backgroundColor: theme.ink },
              !switching && !view.ready && styles.disabled
            ]}
          >
            <Text style={[styles.actionText, styles.actionStrong, { color: theme.surface }]}>
              {switching ? '切り替え中…' : '切り替える'}
            </Text>
          </Pressable>
        </View>
      </View>
    )
  }
  return (
    <Pressable
      testID={`${testID}-switch`}
      accessibilityRole="button"
      accessibilityLabel={`${POD_USAGE_PROVIDER_NAMES[provider]} を ${account.name} に切り替える`}
      aria-disabled={!view.ready}
      disabled={!view.ready}
      onPress={props.onAsk}
      style={[
        styles.switchButton,
        { borderColor: theme.borderStrong },
        !view.ready && styles.disabled
      ]}
    >
      {/* Two parts, so a narrow line breaks between them and never inside a word. */}
      <View style={styles.label}>
        <Text style={[styles.actionText, { color: theme.ink }]}>このアカウントに</Text>
        <Text style={[styles.actionText, { color: theme.ink }]}>切り替える</Text>
      </View>
    </Pressable>
  )
}

/** The others, each a row whose tap only opens or closes it; one open at a time across the sheet. */
export function PodUsageOtherAccounts(props: {
  provider: PodUsageProviderId
  accounts: PodUsageAccountList
  now: number
  stacked: boolean
  view: PodUsageSwitchView
  openKey: string | null
  confirmKey: string | null
  onToggle: (key: string) => void
  onAsk: (account: PodUsageAccount) => void
  onCancel: () => void
  onConfirm: (account: PodUsageAccount) => void
}) {
  const theme = usePodTheme()
  const { provider, now } = props
  const others = props.accounts.list.filter((account) => !account.active)
  // Two rows under one name show their second line closed too, so they never read the same.
  const names = others.map((account) => account.name)
  return (
    <View testID={`pod-usage-others-${provider}`}>
      <Text accessibilityRole="header" style={[styles.othersHeading, { color: theme.ink3 }]}>
        ほかのアカウント
      </Text>
      <PodGroup>
        {others.map((account, index) => {
          const open = props.openKey === account.key
          const summary = podUsageAccountSummary(account, now)
          const note = open ? podUsageAccountNote(account, now) : null
          const twin = names.filter((name) => name === account.name).length > 1
          const Chevron = open ? ChevronUpIcon : ChevronDownIcon
          return (
            <View
              key={account.key}
              style={index > 0 && { borderTopWidth: 1, borderTopColor: theme.groupLine }}
            >
              <Pressable
                testID={`pod-usage-account-${account.key}`}
                accessibilityRole="button"
                accessibilityLabel={podUsageAccountSpeech(provider, account, now)}
                accessibilityHint={
                  open ? '詳細を閉じます' : '詳細を開きます。使用中のアカウントは変わりません'
                }
                aria-expanded={open}
                onPress={() => props.onToggle(account.key)}
                style={({ pressed }) => [
                  styles.other,
                  pressed && { backgroundColor: theme.surfaceHover }
                ]}
              >
                <View style={styles.otherTop}>
                  <View style={styles.names}>
                    <Text style={[styles.otherName, { color: theme.ink }]}>{account.name}</Text>
                    {account.detail && (open || twin) ? (
                      <Text style={[styles.detail, { color: theme.ink3 }]}>{account.detail}</Text>
                    ) : null}
                  </View>
                  <Chevron color={theme.ink3} size={16} />
                </View>
                <View style={styles.summary}>
                  {summary.parts.map((part, partIndex) => (
                    <Text
                      key={`${partIndex}:${part.text}`}
                      style={[
                        styles.summaryPart,
                        {
                          color:
                            part.tone === 'quiet'
                              ? theme.ink3
                              : part.tone === 'normal'
                                ? theme.ink2
                                : podUsageToneColor(theme, part.tone)
                        },
                        (part.tone === 'warning' || part.tone === 'limit') && styles.summaryStrong
                      ]}
                    >
                      {part.text}
                    </Text>
                  ))}
                </View>
              </Pressable>
              {open ? (
                <View testID={`pod-usage-account-${account.key}-detail`} style={styles.opened}>
                  {account.blocked === null && account.reading.groups.length > 0 ? (
                    <PodUsageGroups
                      provider={provider}
                      groups={account.reading.groups}
                      now={now}
                      stacked={props.stacked}
                      lined
                      scope={`pod-usage-account-${account.key}-row`}
                    />
                  ) : null}
                  {note ? <Text style={[styles.note, { color: theme.ink3 }]}>{note}</Text> : null}
                  <SwitchArea
                    provider={provider}
                    account={account}
                    switchable={props.accounts.switchable}
                    view={props.view}
                    confirming={props.confirmKey === account.key}
                    stacked={props.stacked}
                    onAsk={() => props.onAsk(account)}
                    onCancel={props.onCancel}
                    onConfirm={() => props.onConfirm(account)}
                  />
                </View>
              ) : null}
            </View>
          )
        })}
      </PodGroup>
    </View>
  )
}

const styles = StyleSheet.create({
  activeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 11
  },
  activeHeadStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  names: { flex: 1, minWidth: 0, gap: 2 },
  namesStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch' },
  name: { fontSize: 15.5, fontWeight: '600' },
  detail: { fontSize: 12.5, lineHeight: 17 },
  inUse: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  inUseText: { fontSize: 12, fontWeight: '600' },
  othersHeading: {
    fontSize: 12.5,
    fontWeight: '600',
    paddingHorizontal: 6,
    paddingTop: 14,
    paddingBottom: 6
  },
  other: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 4,
    justifyContent: 'center'
  },
  otherTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  otherName: { fontSize: 15, fontWeight: '500' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: 1 },
  summaryPart: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  summaryStrong: { fontWeight: '700' },
  opened: { paddingBottom: 12 },
  note: { fontSize: 12.5, lineHeight: 18, paddingHorizontal: 16, paddingTop: 8 },
  switchButton: {
    minHeight: POD_MIN_TAP_TARGET,
    marginHorizontal: 16,
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14
  },
  confirm: { marginHorizontal: 12, marginTop: 10, borderRadius: 14, padding: 12, gap: 10 },
  question: { fontSize: 13.5, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 10 },
  actionsStacked: { flexDirection: 'column' },
  action: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: POD_MIN_TAP_TARGET,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12
  },
  actionText: { fontSize: 15, textAlign: 'center' },
  label: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  actionStrong: { fontWeight: '600' },
  disabled: { opacity: 0.42 }
})
