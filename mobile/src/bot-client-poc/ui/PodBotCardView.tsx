import { cardJa, copyFeedback } from '../locales/pod-bot-card-ja'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Pressable, Text, View } from 'react-native'
import { isBotAgent } from '../../../../src/shared/bot-types'
import {
  botCreateOfferState,
  type BotCreateOfferRecord
} from '../../../../src/shared/bots/bot-proposal'
import type {
  PodBotCardMessage,
  PodBotCreateResult,
  PodCardActions,
  PodWebhookResult
} from '../core/pod-bot-card'
import type { PodBot } from '../core/pod-chat-model'
import { usePodCardStyles } from './pod-card-styles'
import { podCopyText } from './pod-clipboard'

type Scope = {
  bot: PodBot | null
  bots: readonly PodBot[]
  actions?: PodCardActions
  chatId: string | null
  epoch?: number
}
export const PodBotCardContext = createContext<Scope | null>(null)

export function usePodCardScope(
  bot: PodBot | null,
  bots: readonly PodBot[],
  actions: PodCardActions | undefined,
  chatId: string | null,
  epoch?: number
) {
  return useMemo(() => ({ bot, bots, actions, chatId, epoch }), [bot, bots, actions, chatId, epoch])
}

function CardAction({
  label,
  busy,
  onPress
}: {
  label: string
  busy: boolean
  onPress: () => void
}) {
  const styles = usePodCardStyles()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={[styles.compactPill, styles.botAction, busy && styles.pillDisabled]}
    >
      <Text style={styles.compactPillText} accessibilityLiveRegion="polite">
        {label}
      </Text>
    </Pressable>
  )
}

function useCardMounted() {
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

function WebhookAction({
  hookId,
  botId,
  actions,
  readName
}: {
  hookId: string
  botId: string
  actions: PodCardActions
  readName: boolean
}) {
  const styles = usePodCardStyles()
  const [name, setName] = useState('')
  const [status, setStatus] = useState<PodWebhookResult['status'] | 'busy'>('ready')
  const mounted = useCardMounted()
  const copying = useRef(false)
  useEffect(() => {
    if (!readName) {
      return
    }
    let live = true
    void actions.webhook(botId, hookId).then((result) => {
      if (live && result.status === 'ready') {
        setName(result.name)
      }
    })
    return () => {
      live = false
    }
  }, [actions, botId, hookId, readName])
  const copy = async () => {
    if (copying.current) {
      return
    }
    copying.current = true
    setStatus('busy')
    try {
      const result = await actions.webhook(botId, hookId, {
        wanted: () => mounted.current,
        write: (text) => podCopyText(text, true)
      })
      if (mounted.current) {
        setStatus(result.status)
      }
    } catch {
      if (mounted.current) {
        setStatus('failed')
      }
    } finally {
      copying.current = false
    }
  }
  const busy = status === 'busy'
  return (
    <>
      {name ? <Text style={styles.choiceDesc}>{name}</Text> : null}
      <CardAction
        busy={busy}
        label={busy ? cardJa.copying : status === 'copied' ? copyFeedback.copied : cardJa.copy}
        onPress={() => void copy()}
      />
      {!busy && status !== 'copied' && status !== 'ready' ? (
        <Text accessibilityRole="alert" style={styles.promptNotice}>
          {copyFeedback[status]}
        </Text>
      ) : null}
    </>
  )
}

function CreateAction({ offer, scope }: { offer: BotCreateOfferRecord; scope: Scope }) {
  const styles = usePodCardStyles()
  const { bot, actions, bots } = scope
  const [status, setStatus] = useState<'ready' | 'busy' | PodBotCreateResult | 'failed'>('ready')
  const mounted = useCardMounted()
  const creating = useRef(false)
  const agent = offer.proposal.agent ?? bot?.offerAgent
  if (!actions || bot?.id !== offer.botId || !bot.offerAgent || !agent || !isBotAgent(agent)) {
    return <Text style={styles.choiceDesc}>{cardJa.review}</Text>
  }
  const state = botCreateOfferState(offer, bot, bots)
  if (state.kind !== 'open' || status === 'created') {
    return (
      <Text style={styles.promptNotice}>
        {state.kind === 'deleted'
          ? cardJa.deleted
          : state.kind === 'nameTaken'
            ? cardJa.nameTaken
            : cardJa.created}
      </Text>
    )
  }
  if (status === 'review') {
    return <Text style={styles.promptNotice}>{cardJa.agentUnavailable}</Text>
  }
  const create = async () => {
    if (creating.current) {
      return
    }
    creating.current = true
    setStatus('busy')
    try {
      const result = await actions.create(offer, agent, () => mounted.current)
      if (mounted.current) {
        setStatus(result)
      }
    } catch {
      if (mounted.current) {
        setStatus('failed')
      }
    } finally {
      creating.current = false
    }
  }
  const busy = status === 'busy'
  return (
    <>
      <Text style={styles.choiceDesc}>
        {cardJa.agent} {agent}
      </Text>
      <CardAction
        busy={busy}
        label={busy ? cardJa.creating : cardJa.create}
        onPress={() => void create()}
      />
      {status === 'failed' ? (
        <Text accessibilityRole="alert" style={styles.promptNotice}>
          {cardJa.createFailed}
        </Text>
      ) : null}
    </>
  )
}

export function PodBotCardView({ message }: { message: PodBotCardMessage }) {
  const styles = usePodCardStyles()
  const scope = useContext(PodBotCardContext)
  const { heading, title, detail, hookId, offer } = message
  return (
    <View style={[styles.card, styles.botCard]}>
      <Text style={styles.cardHeader}>{heading}</Text>
      <Text style={styles.cardQuestion}>{title}</Text>
      {detail ? <Text style={styles.choiceDesc}>{detail}</Text> : null}
      {hookId && scope?.bot && scope.actions ? (
        <WebhookAction
          key={JSON.stringify([scope.bot.id, scope.chatId, scope.epoch, hookId])}
          hookId={hookId}
          botId={scope.bot.id}
          actions={scope.actions}
          readName={!detail}
        />
      ) : null}
      {offer && scope ? (
        <CreateAction
          key={JSON.stringify([scope.bot?.id, scope.chatId, scope.epoch, offer.offerId])}
          offer={offer}
          scope={scope}
        />
      ) : null}
    </View>
  )
}
