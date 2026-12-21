import * as z from 'zod'

const id = z.string().min(1)
const position = { notificationSeq: z.number().int().positive(), notificationEpoch: id }
export const podAlertEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('notification'),
    ...position,
    source: z.string(),
    title: z.string(),
    body: z.string(),
    notificationId: id.optional(),
    worktreeId: id.optional(),
    paneKey: z.string().optional(),
    agentState: z.string().optional(),
    desktopAway: z.boolean().optional(),
    desktopAllowed: z.boolean().optional(),
    emittedAt: z.number().optional()
  }),
  z.object({ type: z.literal('dismiss'), ...position, notificationId: id })
])
export const podAlertReady = z.object({ type: z.literal('ready'), subscriptionId: id, epoch: id })
export const podAlertData = z.object({
  sabo: z.object({
    v: z.literal(1),
    hostId: id,
    botId: id.nullable(),
    chatId: id.nullable(),
    itemUid: id.nullable(),
    kind: z.enum(['done', 'blocked', 'item', 'failed'])
  })
})
export const podWatermark = z.object({ epoch: id, seq: z.number().int().nonnegative() })
export type PodWatermark = z.infer<typeof podWatermark>
export type PodAlertTarget = z.infer<typeof podAlertData>['sabo']
export type PodAlertEvent = z.infer<typeof podAlertEvent>
export type PodAlertFrame = z.infer<typeof podAlertReady> | PodAlertEvent
export type PodDemoAlert =
  | 'reply'
  | 'item'
  | 'dismiss'
  | 'current'
  | 'catchup'
  | 'delayed'
  | 'relay'
  | 'direct'
export type PodSubscription = {
  state: 'off' | 'connecting' | 'subscribed' | 'retrying' | 'unsupported' | 'error'
  error?: string
}
export type PodDiagnostics = PodSubscription & { running: boolean }
export type PodAlertSource = {
  demo?(action: PodDemoAlert, view: PodAlertView | null): void
  subscribe(
    listener: (frame: PodAlertFrame) => void,
    status?: (value: PodSubscription) => void
  ): () => void
  missed(
    since: PodWatermark,
    signal: AbortSignal
  ): Promise<{ epoch: string; notifications: PodAlertEvent[] }>
}

export type PodAlertView = {
  hostId: string
  botId: string
  chatId: string | null
  itemsChatId: string | null
}
export type PodAlert = {
  identifier: string
  title: string
  body: string
  data: z.infer<typeof podAlertData>
}
export type PodKeepAlive = {
  stop(): void
  setStatus(state: PodSubscription['state']): void
}
export type PodAlertPresenter = {
  startKeepAlive?(
    ended: (reason: 'stopped' | 'deferred') => void,
    started?: () => void
  ): PodKeepAlive
  checkPermission(): Promise<boolean>
  requestPermission(): Promise<boolean>
  openSettings(): Promise<void>
  showTest?(): Promise<'sent' | 'channel-disabled'>
  show(alert: PodAlert): Promise<void>
  dismiss(identifier: string): Promise<void>
  clearAll(): Promise<void>
  clearView(view: PodAlertView): Promise<void>
}
