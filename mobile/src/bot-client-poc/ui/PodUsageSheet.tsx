// 使用量とリミット: Claude, ChatGPT and Gemini, each window's share used beside what is left, a bar
// filling from the left as it is used, and when it resets on the phone's own clock. Calm in ink,
// 残りわずか in the status orange from 80%, 上限到達 in red at 100%. 今すぐ更新 and how old the
// reading is stay under the rows. A provider with two or more logins names the one in use on its
// card and lists the others under it (PodUsageAccounts); one row is open at a time, and a pending
// question is withdrawn when the row closes, another opens, the sheet closes, Esc or back is
// pressed, or the list it was asked about changes. A question just asked is scrolled into sight,
// its first line first. Everything said here is PodChat's own words.
import { usageJa } from '../locales/pod-usage-ja'
import { useRef, type ComponentRef } from 'react'
import { Pressable, StyleSheet, Text, View, type ScrollView } from 'react-native'
import {
  POD_USAGE_ISSUE_TEXT,
  POD_USAGE_PROVIDER_NAMES,
  podUsageOldestUpdate
} from '../core/pod-usage'
import { POD_USAGE_UNREAD_DETAIL, POD_USAGE_UNREAD_SUMMARY } from '../core/pod-usage-accounts'
import type { PodUsageProvider, PodUsageProviderId, PodUsageState } from '../core/pod-usage-model'
import { podUsageClock, podUsageDate, podUsageUpdatedText } from '../core/pod-usage-time'
import { podFocus, type PodFocusTarget } from './PodOverlay'
import { RefreshIcon } from './PodMenuIcons'
import { PodGroup, usePodStackedControl } from './PodSettingsGroup'
import { PodSheet } from './PodSheet'
import {
  PodUsageActiveHead,
  PodUsageOtherAccounts,
  type PodUsageQuestionShown
} from './PodUsageAccounts'
import { PodUsageGroups } from './PodUsageRows'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import {
  usePodUsageAccounts,
  type PodUsageAccountsControl,
  type PodUsageSheetSwitch
} from './use-pod-usage-accounts'

const PAUSE_NOTE = '少し待つと再度更新できます'

const STATE_WORDS: Partial<Record<PodUsageProvider['state'], string>> = {
  loading: '読み込み中…',
  unread: '未取得',
  'not-set-up': '未設定',
  failed: '取得できません'
}

function ProviderSection({
  provider,
  now,
  stacked,
  accounts,
  onTop,
  onQuestionShown
}: {
  provider: PodUsageProvider
  now: number
  stacked: boolean
  accounts: PodUsageAccountsControl
  onTop: (provider: PodUsageProviderId, y: number) => void
  onQuestionShown: PodUsageQuestionShown
}) {
  const theme = usePodTheme()
  const name = POD_USAGE_PROVIDER_NAMES[provider.id]
  const list = provider.accounts ?? null
  const active = list?.list.find((account) => account.active) ?? null
  const waitingEmpty = provider.issue === 'waiting' && provider.groups.length === 0
  const stateWord =
    provider.groups.length === 0
      ? waitingEmpty
        ? POD_USAGE_UNREAD_SUMMARY
        : (STATE_WORDS[provider.state] ?? null)
      : null
  const notes: string[] = []
  if (waitingEmpty) {
    notes.push(POD_USAGE_UNREAD_DETAIL)
  } else if (provider.issue) {
    const at = provider.groups.length > 0 && provider.updatedAt !== null ? provider.updatedAt : null
    notes.push(
      `${at === null ? '' : `${podUsageClock(at, now)} 時点の値です。`}${POD_USAGE_ISSUE_TEXT[provider.issue]}`
    )
  }
  if (provider.state === 'ready' && provider.groups.length === 0) {
    notes.push('表示できる枠はありません')
  }
  if (provider.resetCredits) {
    const expires = provider.resetCredits.nextExpiresAt
    notes.push(
      `リセットクレジット：${provider.resetCredits.available}回分あり` +
        (expires !== null && expires > now ? `（次の失効 ${podUsageDate(expires)}）` : '')
    )
  }
  return (
    <View
      testID={`pod-usage-provider-${provider.id}`}
      onLayout={(event) => onTop(provider.id, event.nativeEvent.layout.y)}
    >
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.headingText, { color: theme.ink2 }]}>
          {name}
        </Text>
        {stateWord && !active ? (
          <Text style={[styles.headingState, { color: theme.ink3 }]}>{stateWord}</Text>
        ) : null}
      </View>
      {active || provider.groups.length > 0 ? (
        <PodGroup>
          {active ? (
            <PodUsageActiveHead
              provider={provider.id}
              account={active}
              all={list?.list}
              stacked={stacked}
            />
          ) : null}
          {active && stateWord ? (
            <Text
              style={[styles.cardState, { color: theme.ink3, borderTopColor: theme.groupLine }]}
            >
              {stateWord}
            </Text>
          ) : null}
          <PodUsageGroups
            provider={provider.id}
            groups={provider.groups}
            now={now}
            stacked={stacked}
            lined={active !== null}
          />
        </PodGroup>
      ) : null}
      {notes.map((note) => (
        <Text key={note} style={[styles.note, { color: theme.ink3 }]}>
          {note}
        </Text>
      ))}
      {list && active ? (
        <PodUsageOtherAccounts
          provider={provider.id}
          accounts={list}
          now={now}
          stacked={stacked}
          view={accounts.view(provider.id)}
          openKey={accounts.ui.open?.provider === provider.id ? accounts.ui.open.key : null}
          confirmKey={accounts.confirmKey(provider.id, list)}
          onToggle={(key) => accounts.toggle(provider.id, key)}
          onAsk={(account) => accounts.ask(provider, account)}
          onCancel={accounts.cancel}
          onConfirm={(account) => accounts.confirm(provider.id, account)}
          onQuestionShown={onQuestionShown}
        />
      ) : null}
    </View>
  )
}

function UsageFooter({
  state,
  connected,
  now,
  onRefresh
}: {
  state: PodUsageState
  connected: boolean
  now: number
  onRefresh: () => void
}) {
  const theme = usePodTheme()
  // The pause after an update is said in words, not counted down: a clock ticking every second
  // would keep a screen reader's view of the sheet changing for nothing.
  const pausing = state.refresh.availableAt !== null
  const running = state.refresh.running
  // A switch on its way holds 今すぐ更新 back: the two never run together.
  const disabled = running || pausing || !connected || state.switching !== null
  const updated = podUsageUpdatedText(podUsageOldestUpdate(state.usage), now)
  const completed = pausing && state.refresh.lastResult === 'ok'
  const label = running ? '更新中…' : completed ? '更新済み' : '今すぐ更新'
  const status = [
    connected ? null : '未接続',
    state.usage ? updated.text : null,
    state.usage && updated.stale ? '古い可能性があります' : null
  ].filter((part): part is string => part !== null)
  return (
    <View style={styles.footer}>
      <Pressable
        testID="pod-usage-refresh"
        accessibilityRole="button"
        accessibilityLabel={pausing ? `${label}。${PAUSE_NOTE}` : label}
        accessibilityState={{ disabled, busy: running }}
        disabled={disabled}
        onPress={onRefresh}
        style={({ pressed }) => [styles.refresh, pressed && { backgroundColor: theme.surfaceSoft }]}
      >
        <View
          style={[
            styles.refreshIcon,
            { backgroundColor: theme.surfaceSoft },
            disabled && styles.disabled
          ]}
        >
          <RefreshIcon color={theme.ink2} size={18} />
        </View>
        <View style={styles.refreshBody}>
          {/* Dimmed while it can't run; how long until it can stays readable under it. */}
          <Text style={[styles.refreshLabel, { color: theme.ink }, disabled && styles.disabled]}>
            {label}
          </Text>
          {pausing ? (
            <Text style={[styles.refreshDetail, { color: theme.ink3 }]}>{PAUSE_NOTE}</Text>
          ) : null}
        </View>
      </Pressable>
      {status.length > 0 ? (
        <View style={styles.status} testID="pod-usage-updated">
          {status.map((part) => (
            <Text
              key={part}
              style={[
                styles.statusText,
                { color: part === '古い可能性があります' ? theme.statusAccent : theme.ink3 }
              ]}
            >
              {part}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function SheetNotice({ children }: { children: string }) {
  const theme = usePodTheme()
  return <Text style={[styles.notice, { color: theme.ink3 }]}>{children}</Text>
}

export function PodUsageSheet(props: {
  state: PodUsageState
  connected: boolean
  now: number
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onRefresh: () => void
  /** Absent where the host takes no switch from this phone. */
  onSwitch?: PodUsageSheetSwitch
}) {
  const stacked = usePodStackedControl()
  const { state, connected } = props
  const scroller = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const body = useRef<ComponentRef<typeof View>>(null)
  const tops = useRef<{ body: number; sections: Partial<Record<PodUsageProviderId, number>> }>({
    body: 0,
    sections: {}
  })
  /** Where the rows stand in the sheet: how far they are scrolled, and how tall the view is. */
  const view = useRef({ scrolled: 0, height: 0 })
  /** The login just asked about, until its question is laid out and scrolled into sight. */
  const revealing = useRef<string | null>(null)
  const accounts = usePodUsageAccounts({
    ...props,
    onAsked: (key) => {
      revealing.current = key
    },
    // The opened row closes on a switch and the rows under it move up: show the card now in use.
    onSwitched: (provider) => {
      const section = tops.current.sections[provider]
      if (section !== undefined) {
        scroller.current?.scrollTo({ y: tops.current.body + section, animated: true })
      }
    }
  })
  // A question just asked comes into sight, its first line first: on a short screen the buttons
  // follow under it, with the login named again right over them.
  const onQuestionShown: PodUsageQuestionShown = (key, block, question) => {
    const rows = body.current
    if (revealing.current !== key || !block || !rows) {
      return
    }
    revealing.current = null
    // The question is read first: the keyboard's and the screen reader's focus moves to it.
    podFocus(question)
    block.measureLayout(rows, (_left, top, _width, height) => {
      const margin = 12
      const start = tops.current.body + top
      const { scrolled, height: shown } = view.current
      const end = start + height
      const y =
        start < scrolled + margin
          ? start - margin
          : end > scrolled + shown - margin
            ? Math.min(start - margin, end - shown + margin)
            : null
      if (y !== null) {
        scroller.current?.scrollTo({ y: Math.max(0, y), animated: true })
      }
    })
  }
  const providers = state.usage?.providers ?? []
  const nothingSetUp =
    providers.length > 0 && providers.every((provider) => provider.state === 'not-set-up')
  return (
    <PodSheet
      title={usageJa.heading}
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-usage"
      scroll={{
        ref: (node) => {
          scroller.current = node
        },
        scrollEventThrottle: 32,
        onScroll: (event) => {
          view.current.scrolled = event.nativeEvent.contentOffset.y
        },
        onLayout: (event) => {
          view.current.height = event.nativeEvent.layout.height
        }
      }}
      footer={
        <UsageFooter
          state={state}
          connected={connected}
          now={props.now}
          onRefresh={props.onRefresh}
        />
      }
    >
      <View
        ref={body}
        style={styles.body}
        onLayout={(event) => {
          tops.current.body = event.nativeEvent.layout.y
        }}
      >
        {state.usage === null ? (
          <SheetNotice>
            {!connected
              ? usageJa.disconnected
              : state.status === 'unavailable'
                ? usageJa.unsupported
                : state.status === 'unreadable'
                  ? usageJa.oldVersion
                  : usageJa.loading}
          </SheetNotice>
        ) : (
          <>
            {nothingSetUp ? <SheetNotice>{usageJa.noProviders}</SheetNotice> : null}
            {providers.map((provider) => (
              <ProviderSection
                key={provider.id}
                provider={provider}
                now={props.now}
                stacked={stacked}
                accounts={accounts}
                onTop={(id, y) => {
                  tops.current.sections[id] = y
                }}
                onQuestionShown={onQuestionShown}
              />
            ))}
          </>
        )}
      </View>
    </PodSheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingBottom: 8 },
  notice: { fontSize: 13.5, lineHeight: 20, textAlign: 'center', paddingVertical: 20 },
  heading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 8,
    paddingHorizontal: 6,
    paddingTop: 14,
    paddingBottom: 8
  },
  headingText: { fontSize: 13.5, fontWeight: '600', letterSpacing: 0.1 },
  headingState: { fontSize: 13 },
  cardState: {
    fontSize: 13.5,
    lineHeight: 19,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1
  },
  note: { fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingTop: 8 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 2
  },
  refresh: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: POD_MIN_TAP_TARGET + 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    flexShrink: 1
  },
  disabled: { opacity: 0.42 },
  refreshIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  refreshBody: { flexShrink: 1 },
  refreshLabel: { fontSize: 15.5 },
  refreshDetail: { fontSize: 12, marginTop: 2 },
  status: { alignItems: 'flex-end', paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1 },
  statusText: { fontSize: 12.5, lineHeight: 17, textAlign: 'right' }
})
