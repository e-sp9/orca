// @vitest-environment happy-dom

import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoPodUsage } from '../adapters/mock-pod-chat-demo-usage'
import {
  POD_USAGE_EMPTY_STATE,
  type PodUsageProviderId,
  type PodUsageState,
  type PodUsageSwitchOutcome
} from '../core/pod-usage-model'
import { PodUsageSheet } from './PodUsageSheet'
import { POD_DARK, POD_LIGHT, PodThemeContext } from './pod-theme'

const dimensions = vi.hoisted(() => ({ width: 390, height: 844, scale: 1, fontScale: 1 }))
vi.mock('react-native', async () => {
  const web: Record<string, unknown> = await vi.importActual('react-native-web')
  return {
    ...web,
    Keyboard: Object.assign({}, web.Keyboard, { metrics: () => undefined }),
    useWindowDimensions: () => dimensions
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

const NOW = new Date(2026, 11, 12, 16, 40).getTime()
const PERSONAL = 'pod-usage-account-demo-claude-personal'
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(async () => tree?.unmount())
  tree = undefined
  vi.restoreAllMocks()
  dimensions.width = 390
  dimensions.fontScale = 1
})

function multi(extra: Partial<PodUsageState> = {}): PodUsageState {
  return {
    ...POD_USAGE_EMPTY_STATE,
    status: 'ready',
    usage: demoPodUsage('multi', NOW),
    live: true,
    ...extra
  }
}

type Switch = (provider: PodUsageProviderId, key: string) => Promise<PodUsageSwitchOutcome>

function sheet(state: PodUsageState, onSwitch?: Switch, connected = true, onClose = () => {}) {
  return (
    <PodThemeContext.Provider value={POD_LIGHT}>
      <PodUsageSheet
        state={state}
        connected={connected}
        now={NOW}
        bottomInset={0}
        topInset={0}
        origin={null}
        onClose={onClose}
        onRefresh={() => {}}
        onSwitch={onSwitch}
      />
    </PodThemeContext.Provider>
  )
}

async function render(
  state: PodUsageState,
  onSwitch?: Switch,
  connected = true,
  onClose = () => {}
) {
  await act(async () => {
    tree = create(sheet(state, onSwitch, connected, onClose))
  })
}

async function rerender(state: PodUsageState, onSwitch?: Switch) {
  await act(async () => tree?.update(sheet(state, onSwitch)))
}

function texts(): string[] {
  return (tree?.root.findAllByType(Text) ?? []).flatMap((node) => {
    const children: unknown[] = [node.props.children].flat()
    const own = children.filter((child) => typeof child === 'string' || typeof child === 'number')
    return own.length > 0 ? [own.join('')] : []
  })
}

function pressable(testID: string): ReactTestInstance | undefined {
  return tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
}

function shown(testID: string): boolean {
  return (tree?.root.findAllByProps({ testID }).length ?? 0) > 0
}

async function press(testID: string) {
  const button = pressable(testID)
  if (!button) {
    throw new Error(`Missing ${testID}`)
  }
  await act(async () => button.props.onPress({ nativeEvent: {}, currentTarget: null }))
}

const QUESTION =
  'この接続先の Claude を「personal@example.jp」に切り替えますか？接続先の PC で開いている Claude のチャットの次の送信や、これから起動するチャット・ターミナルに適用されます。PC 側の設定によっては実行中の Claude ターミナルが再起動され、進行中のサインインは中断される場合があります。'

/** The demo's logins with the one keyed `key` in use, under the list's revision `revision`. */
function inUse(key: string, revision: number): PodUsageState {
  const state = multi()
  const usage = state.usage
  return {
    ...state,
    usage: usage && {
      providers: usage.providers.map((provider) =>
        provider.accounts
          ? {
              ...provider,
              accounts: {
                ...provider.accounts,
                revision,
                list: provider.accounts.list.map((account) => ({
                  ...account,
                  active: account.key === key
                }))
              }
            }
          : provider
      )
    }
  }
}

describe('the logins of a provider with two or more', () => {
  it('names the one in use and lists the others with their summaries, nothing to switch yet', async () => {
    await render(multi(), vi.fn<Switch>())
    const words = texts()
    expect(words).toEqual(
      expect.arrayContaining([
        '会社',

        '使用中',
        'ほかのアカウント',
        'personal@example.jp',
        '5時間 12% 使用',
        '・ 週次 40% 使用',
        '・ Fable 8% 使用',
        '5時間 84% 使用 残りわずか',
        'システム既定',
        '未取得（次に動くと更新）',
        '検証用',
        'サインインが必要です'
      ])
    )
    expect(words).not.toContain('work@example.com')
    // Closed rows: their second lines and every switch button stay out of sight.
    expect(words).not.toContain('cli@example.jp')
    expect(
      tree?.root.findAll((node) => String(node.props.testID).endsWith('-switch'))
    ).toHaveLength(0)
    // ChatGPT and Gemini have one login each: their cards stay as they were.
    expect(shown('pod-usage-others-chatgpt') || shown('pod-usage-others-gemini')).toBe(false)
    expect(shown('pod-usage-others-claude')).toBe(true)
    expect(words.filter((word) => word === 'ほかのアカウント')).toHaveLength(1)
  })

  it('opens a row on a tap and sends nothing; one row open at a time', async () => {
    const onSwitch = vi.fn<Switch>()
    await render(multi(), onSwitch)
    await press(PERSONAL)
    expect(pressable(PERSONAL)?.props['aria-expanded']).toBe(true)
    expect(shown(`${PERSONAL}-row-main:five-hour`)).toBe(true)
    expect(pressable(`${PERSONAL}-switch`)?.props).toMatchObject({
      accessibilityLabel: 'Claude を personal@example.jp に切り替える',
      disabled: false
    })
    await press('pod-usage-account-demo-claude-system')
    expect(pressable(PERSONAL)?.props['aria-expanded']).toBe(false)
    expect(texts()).toContain('cli@example.jp')
    expect(texts()).toContain('このアカウントが次に動くと使用量が更新されます')
    await press('pod-usage-account-demo-claude-system')
    expect(shown('pod-usage-account-demo-claude-system-detail')).toBe(false)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('asks in the same place before a switch, and withdraws the question when asked to', async () => {
    const onSwitch = vi.fn<Switch>()
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    expect(texts()).toContain(QUESTION)
    expect(announce).toHaveBeenCalledWith(QUESTION)
    expect(pressable(`${PERSONAL}-switch`)).toBeUndefined()
    await press(`${PERSONAL}-cancel`)
    expect(texts()).not.toContain(QUESTION)
    expect(pressable(`${PERSONAL}-switch`)).toBeDefined()
    // Opening another row withdraws it too.
    await press(`${PERSONAL}-switch`)
    await press('pod-usage-account-demo-claude-side')
    await press(PERSONAL)
    expect(texts()).not.toContain(QUESTION)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('moves the keyboard’s and the screen reader’s focus to the question once asked (Sol m1)', async () => {
    const nodes = new Map<string, HTMLElement>()
    await act(async () => {
      tree = create(sheet(multi(), vi.fn<Switch>()), {
        // Host nodes on the page, each a focusable element only where the sheet makes it one.
        createNodeMock: (element) => {
          const node = document.createElement('div')
          const props = element.props
          if (props && typeof props === 'object') {
            if ('tabIndex' in props && props.tabIndex !== undefined) {
              node.setAttribute('tabindex', String(props.tabIndex))
            }
            if ('data-testid' in props && typeof props['data-testid'] === 'string') {
              nodes.set(props['data-testid'], node)
            } else if ('testID' in props && typeof props.testID === 'string') {
              nodes.set(props.testID, node)
            }
          }
          document.body.append(node)
          return node
        }
      })
    })
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    const question = nodes.get(`${PERSONAL}-question`)
    expect(question?.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).not.toBe(question)
    const block = tree?.root
      .findAllByType(View)
      .find((node) => node.props.testID === `${PERSONAL}-confirm-block`)
    await act(async () =>
      block?.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 200 } } })
    )
    expect(document.activeElement).toBe(question)
  })

  it('withdraws the question on Esc before the sheet itself closes', async () => {
    const onClose = vi.fn()
    await render(multi(), vi.fn<Switch>(), true, onClose)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(texts()).not.toContain(QUESTION)
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('switches only on 切り替える, shows it on its way, and closes the row once done', async () => {
    let finish: (outcome: PodUsageSwitchOutcome) => void = () => {}
    const onSwitch = vi.fn<Switch>(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    // Whom it switches to stands right over the buttons, and the buttons say it aloud.
    expect(shown(`${PERSONAL}-target`)).toBe(true)
    expect(pressable(`${PERSONAL}-confirm`)?.props.accessibilityLabel).toBe(
      'Claude を personal@example.jp に切り替える'
    )
    await press(`${PERSONAL}-confirm`)
    expect(onSwitch).toHaveBeenCalledWith('claude', 'demo-claude-personal', 1)
    await rerender(
      multi({ switching: { provider: 'claude', accountKey: 'demo-claude-personal' } }),
      onSwitch
    )
    expect(texts()).toContain('切り替え中…')
    expect(pressable(`${PERSONAL}-confirm`)?.props).toMatchObject({
      'aria-disabled': true,
      'aria-busy': true
    })
    expect(pressable(`${PERSONAL}-cancel`)?.props.disabled).toBe(true)
    expect(pressable('pod-usage-refresh')?.props.disabled).toBe(true)
    await rerender(multi(), onSwitch)
    await act(async () => finish({ status: 'ok' }))
    expect(shown(`${PERSONAL}-detail`)).toBe(false)
  })

  it('keeps the row open after a failed switch, the question withdrawn', async () => {
    const onSwitch = vi.fn<Switch>(async () => ({ status: 'failed', reason: 'unknown-result' }))
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    await press(`${PERSONAL}-confirm`)
    expect(shown(`${PERSONAL}-detail`)).toBe(true)
    expect(texts()).not.toContain(QUESTION)
    expect(pressable(`${PERSONAL}-switch`)).toBeDefined()
  })

  it('withdraws the question for good once the list moves, even back to where it was', async () => {
    const onSwitch = vi.fn<Switch>(async () => ({ status: 'failed', reason: 'gone' }))
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    expect(texts()).toContain(QUESTION)
    // The PC moves to another login, then back: the list is as it was, at a later revision.
    await rerender(inUse('demo-claude-side', 2), onSwitch)
    expect(texts()).not.toContain(QUESTION)
    await rerender(inUse('demo-claude-work', 3), onSwitch)
    expect(texts()).not.toContain(QUESTION)
    expect(pressable(`${PERSONAL}-confirm`)).toBeUndefined()
    expect(pressable(`${PERSONAL}-switch`)).toBeDefined()
    // Asked again, the switch names the revision it was asked under.
    await press(`${PERSONAL}-switch`)
    await press(`${PERSONAL}-confirm`)
    expect(onSwitch).toHaveBeenCalledWith('claude', 'demo-claude-personal', 3)
  })

  it('names two logins of one name apart aloud and in the question, and offers none it can’t tell apart', async () => {
    const state = multi()
    const usage = state.usage
    const twins: PodUsageState = {
      ...state,
      usage: usage && {
        providers: usage.providers.map((provider) =>
          provider.accounts
            ? {
                ...provider,
                accounts: {
                  ...provider.accounts,
                  list: provider.accounts.list.map((account) =>
                    account.key === 'demo-claude-personal'
                      ? { ...account, name: '会社', detail: 'personal@example.jp' }
                      : account.key === 'demo-claude-system'
                        ? { ...account, blocked: 'same-name' as const }
                        : account
                  )
                }
              }
            : provider
        )
      }
    }
    await render(twins, vi.fn<Switch>())
    // Under the same name as the one in use, its second line shows closed, and is said aloud.
    expect(texts()).toContain('personal@example.jp')
    expect(pressable(PERSONAL)?.props.accessibilityLabel).toMatch(
      /^Claude、ほかのアカウント、会社（personal@example\.jp）。/
    )
    await press(PERSONAL)
    expect(pressable(`${PERSONAL}-switch`)?.props.accessibilityLabel).toBe(
      'Claude を 会社（personal@example.jp） に切り替える'
    )
    await press(`${PERSONAL}-switch`)
    expect(
      texts().some((text) => text.includes('「会社（personal@example.jp）」に切り替えますか？'))
    ).toBe(true)
    expect(texts()).toContain('会社（personal@example.jp）')
    // One nothing tells apart says so, and offers no switch.
    await press('pod-usage-account-demo-claude-system')
    expect(texts()).toContain('接続先の PC で名前を付けて区別すると選べます')
    expect(pressable('pod-usage-account-demo-claude-system-switch')).toBeUndefined()
  })

  it('offers no switch for a login that needs a sign-in, nor while not connected', async () => {
    await render(multi(), vi.fn<Switch>())
    await press('pod-usage-account-demo-claude-test')
    expect(texts()).toContain('接続先の PC でサインインし直すと選べます')
    expect(pressable('pod-usage-account-demo-claude-test-switch')).toBeUndefined()
    await render(multi({ live: false }), vi.fn<Switch>())
    await press(PERSONAL)
    expect(texts()).toContain('接続すると切り替えられます')
    expect(pressable(`${PERSONAL}-switch`)).toBeUndefined()
  })

  it('offers no switch while the host’s list is read again; a question asked waits without 切り替える', async () => {
    const onSwitch = vi.fn<Switch>()
    const held = (state: PodUsageState): PodUsageState => ({
      ...state,
      usage: state.usage && {
        providers: state.usage.providers.map((provider) =>
          provider.accounts
            ? { ...provider, accounts: { ...provider.accounts, held: true } }
            : provider
        )
      }
    })
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    await rerender(held(multi()), onSwitch)
    expect(texts()).toContain(QUESTION)
    expect(pressable(`${PERSONAL}-confirm`)?.props.disabled).toBe(true)
    await press(`${PERSONAL}-cancel`)
    expect(texts()).toContain('アカウントの一覧を確認しています')
    expect(pressable(`${PERSONAL}-switch`)).toBeUndefined()
    // The list comes back as it was: the switch is offered again.
    await rerender(multi(), onSwitch)
    expect(pressable(`${PERSONAL}-switch`)).toBeDefined()
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('says why 切り替える waits inside the question asked, the read failing too, without withdrawing it (Astra m4)', async () => {
    const onSwitch = vi.fn<Switch>()
    const held =
      (checkFailed: boolean) =>
      (state: PodUsageState): PodUsageState => ({
        ...state,
        usage: state.usage && {
          providers: state.usage.providers.map((provider) =>
            provider.accounts
              ? { ...provider, accounts: { ...provider.accounts, held: true, checkFailed } }
              : provider
          )
        }
      })
    const note = () =>
      tree?.root.findAllByType(Text).find((node) => node.props.testID === `${PERSONAL}-held`)
    await render(multi(), onSwitch)
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    expect(note()).toBeUndefined()
    await rerender(held(false)(multi()), onSwitch)
    expect(texts()).toContain(QUESTION)
    expect(note()?.props.children).toBe('アカウントの一覧を確認しています')
    await rerender(held(true)(multi()), onSwitch)
    expect(texts()).toContain(QUESTION)
    expect(note()?.props.children).toBe(
      'アカウントの一覧を確認できませんでした。今すぐ更新で再試行できます'
    )
    expect(note()?.props.accessibilityLiveRegion).toBe('polite')
    expect(pressable(`${PERSONAL}-confirm`)?.props.disabled).toBe(true)
    expect(pressable(`${PERSONAL}-cancel`)?.props.disabled).toBe(false)
    // 今すぐ更新 read it: the note goes and 切り替える can be pressed.
    await rerender(multi(), onSwitch)
    expect(note()).toBeUndefined()
    expect(pressable(`${PERSONAL}-confirm`)?.props.disabled).toBe(false)
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it('says 今すぐ更新 reads a held list again once its read failed, never that it is still being read (Astra m1)', async () => {
    const onSwitch = vi.fn<Switch>()
    await render(multi({ usage: demoPodUsage('held-fail', NOW) }), onSwitch)
    await press(PERSONAL)
    expect(texts()).toContain('アカウントの一覧を確認できませんでした。今すぐ更新で再試行できます')
    expect(texts()).not.toContain('アカウントの一覧を確認しています')
    expect(pressable(`${PERSONAL}-switch`)).toBeUndefined()
    expect(onSwitch).not.toHaveBeenCalled()
  })

  it.each([
    ['light', POD_LIGHT],
    ['dark', POD_DARK]
  ] as const)('marks 使用中 in a frame, not colour alone, in %s', async (_, theme) => {
    await act(async () => {
      tree = create(
        <PodThemeContext.Provider value={theme}>
          <PodUsageSheet
            state={multi()}
            connected
            now={NOW}
            bottomInset={0}
            topInset={0}
            origin={null}
            onClose={() => {}}
            onRefresh={() => {}}
          />
        </PodThemeContext.Provider>
      )
    })
    const head = tree?.root
      .findAllByType(View)
      .find((node) => node.props.testID === 'pod-usage-active-claude')
    expect(head?.props.accessibilityLabel).toBe('Claude、使用中のアカウント、会社')
    const frame = head
      ?.findAllByType(View)
      .find((node) => StyleSheet.flatten(node.props.style)?.borderWidth === 1)
    expect(StyleSheet.flatten(frame?.props.style)).toMatchObject({ borderColor: theme.ink2 })
  })

  it('stacks やめる over 切り替える, each 48 high, on a narrow screen with large text', async () => {
    dimensions.width = 320
    dimensions.fontScale = 1.35
    await render(multi(), vi.fn<Switch>())
    await press(PERSONAL)
    await press(`${PERSONAL}-switch`)
    const actions = tree?.root
      .findAllByType(View)
      .find((node) => node.props.testID === `${PERSONAL}-actions`)
    expect(StyleSheet.flatten(actions?.props.style)).toMatchObject({ flexDirection: 'column' })
    for (const id of [`${PERSONAL}-cancel`, `${PERSONAL}-confirm`]) {
      const style = StyleSheet.flatten(pressable(id)?.props.style)
      expect(style.minHeight).toBeGreaterThanOrEqual(48)
    }
    // Names, emails, summaries and the question wrap rather than being cut short.
    const sections = (tree?.root.findAllByType(View) ?? []).filter((node) =>
      ['pod-usage-active-claude', 'pod-usage-others-claude'].includes(String(node.props.testID))
    )
    expect(sections).toHaveLength(2)
    const cut = sections
      .flatMap((section) => section.findAllByType(Text))
      .filter((node) => node.props.numberOfLines !== undefined)
    expect(cut).toHaveLength(0)
  })
})

describe('a provider with one login whose token lapsed', () => {
  it('waits for its next run instead of asking for a sign-in', async () => {
    const usage = demoPodUsage('normal', NOW)
    const waiting: PodUsageState = {
      ...multi(),
      usage: usage && {
        providers: usage.providers.map((provider) =>
          provider.id === 'chatgpt'
            ? { ...provider, state: 'failed', groups: [], issue: 'waiting', updatedAt: null }
            : provider.id === 'claude'
              ? {
                  ...provider,
                  issue: 'waiting',
                  updatedAt: new Date(2026, 11, 12, 14, 20).getTime()
                }
              : provider
        )
      }
    }
    await render(waiting)
    const words = texts()
    expect(words).toEqual(
      expect.arrayContaining([
        '14:20 時点の値です。次にこのアカウントが動くと更新されます',
        '未取得（次に動くと更新）',
        'このアカウントが次に動くと使用量が更新されます'
      ])
    )
    expect(words.some((word) => word.includes('サインイン'))).toBe(false)
    expect(shown('pod-usage-others-claude')).toBe(false)
  })
})
