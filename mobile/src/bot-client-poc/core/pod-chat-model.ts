import type { PodBotCardMessage } from './pod-bot-card'
// PodChat's own view of bots and chats. The UI reads only these types, so it never depends on the
// host's wire shapes; adapters translate the official RPC replies into them.

/** The twelve shapes: PodChat's own small solid objects (no faces), one per bot. */
export type PodShapeId =
  | 'capsule'
  | 'monolith'
  | 'prism'
  | 'orbit'
  | 'quatro'
  | 'hexagon'
  | 'stack'
  | 'droplet'
  | 'cross'
  | 'dome'
  | 'spark'
  | 'pebble'

/** How a desktop picture reads on a canvas: mostly near-white, mostly near-black, or neither. */
export type PodPictureTone = 'light' | 'dark' | 'mid'

/** The picture the desktop set for a bot (its upload), ready to draw. `opaque`: it fills its square
 *  with a background of its own, so it is drawn as a rounded tile. */
export type PodBotPicture = { uri: string; tone: PodPictureTone; opaque: boolean }

/**
 * A bot's avatar: its shape and colour (#RRGGBB). Where the desktop set a picture (an upload) or
 * an emoji, that is drawn instead of the shape; the colour is the chat's theme colour either way.
 */
export type PodGlyph = {
  shape: PodShapeId
  color: string
  picture?: PodBotPicture | null
  pictureBorder?: string
  emoji?: string | null
}

export type PodBot = {
  offerAgent?: string
  acceptedOffers?: { offerId: string; botId: string }[]
  id: string
  name: string
  /** The Home Chat's session; null until the host has made one. */
  homeChatId: string | null
  /** The chats open now (podThreadShelves' `open`): what the badge and the quick bar count. */
  chatCount?: number
  /** The chats the host listed, by stable chat id: open ones, and the rest kept as history. The
   *  list counts each bot's open chats from them with what this phone hid or opened. */
  chatIds?: PodBotChatIds
  /** Visible Needs you count, as the host's `bots.list` reports it. */
  needsYou: number
  /** A chat of the bot is replying right now. */
  working: boolean | null
  itemStaleDays?: number | null
  paused: boolean
  /** The last line said, for the list row. */
  preview: string | null
  lastActiveAt: number | null
  /** The host's chosen colour, when it set one; the glyph falls back to a palette colour. */
  avatarColor: string | null
  /** The desktop's avatar as `bots.list` names it: `upload:<version>` (a picture read with
   *  `readBotAvatar`), `mascot:<id>` or an emoji. Null or absent when none was set. */
  avatar?: string | null
  /** The bot's home folder workspace: where its chats' host-side images are read. */
  workspaceId: string | null
  /** When the bot was made, so glyphs are handed out oldest first and stay put as bots are added. */
  createdAt: number | null
  /** Its chats' workers by chat, from its chat tree: absent until the tree is read. The counts below
   *  are worked out from them, so a chat deleted here leaves them too. */
  workerChats?: readonly PodWorkerChat[]
  /** Workers at work now in any of its chats (podWorkerActive), its replying turn aside. */
  runningWorkerCount?: number
  /** Workers not yet settled: at work, waiting on the person or the bot, or out of contact. */
  unsettledWorkerCount?: number
  /** The newest worker at work's task, for the list's line; null when none is at work. */
  runningWorkerTitle?: string | null
}

export type PodBotChatIds = { open: readonly string[]; past: readonly string[] }

/** How the host says a worker stands: `unreachable` is open but out of contact. */
export type PodWorkerState =
  | 'running'
  | 'needs-you'
  | 'asking-bot'
  | 'unreachable'
  | 'done'
  | 'failed'

/** One worker (a Dispatch, a handed-over agent or a run's terminal) under a chat, as its tree lists it. */
export type PodThreadWorker = {
  key: string
  /** Its task. */
  title: string
  state: PodWorkerState
  startedAt: number
  /** The agent it runs on (`claude`, `codex`), when the host names it. */
  agent?: string
  dispatchId?: string
  /** An open Dispatch whose agent finished its turn. */
  idle?: true
  /** Its turn is over and it waits on background tasks it started. */
  waitsOnBackground?: true
  note?: 'handed-over' | 'from-closed-chat' | 'automation-terminal'
}

/** One chat's unsettled workers, summed for the bot list. */
export type PodWorkerChat = {
  itemsChatId: string
  /** At work now. */
  active: number
  /** Not settled, at work or not (the host's total, rows it left out included). */
  unsettled: number
  /** The newest worker at work, for the bot's line. */
  lead: { title: string; startedAt: number } | null
}

export type PodThreadLive = 'replying' | 'needs-you' | 'idle'

/** Where a chat came from, as the host's chat tree says: its Home, a side chat, an automation's
 *  run or an outside thread. */
export type PodThreadOrigin = 'home' | 'side' | 'automation' | 'slack' | 'linear' | 'github'

export type PodThread = {
  /** The session to open: the chat's live session when a /clear moved it past the chat's id. */
  chatId: string
  /** The chat's own id in the bot's chat tree, which its Bot items name. */
  itemsChatId: string
  title: string
  /** The bot's current Home Chat (an ended Home is history, not this). */
  home: boolean
  live: PodThreadLive
  lastActiveAt: number
  preview: string | null
  closed: boolean
  /** Absent on a chat this phone made and the host hasn't listed yet. */
  origin?: PodThreadOrigin
  /** Its tab is open on the desktop; absent when the host doesn't say (an older host). */
  tab?: boolean
  closedAt?: number
  /** A run that only has a terminal: there is no conversation to open, send to or delete. */
  run?: { automationId: string; runId: string }
  /** Another person's Home Chat, by their name. */
  homeOf?: string
  /** A group room member's chat: the room still uses it, so it is never deleted from here. */
  groupRoom?: true
  /** Its unsettled workers, waiting on the person first, then newest; absent when it has none. */
  running?: readonly PodThreadWorker[]
  /** How many unsettled workers the host counts: at least `running`'s length, more when the host
   *  pages them or rows it sent could not be read. Absent when it has none. */
  runningTotal?: number
}

/** What the host said to a delete (`agentSession.delete`). */
export type PodThreadDeleteRefusal = 'workers' | 'group' | 'home' | 'not-found' | 'unavailable'
export type PodThreadDeleteOutcome =
  | { outcome: 'deleted' }
  | { outcome: 'refused'; reason: PodThreadDeleteRefusal }

/** Whether this host can delete a chat now: `unsupported` for one too old to take a phone's
 *  delete, `offline` while the link is down. */
export type PodThreadDeletion = 'available' | 'unsupported' | 'offline'

export type PodAskOptionIntent = 'allow' | 'deny' | 'neutral'

export type PodAskOption = {
  id: string
  label: string
  description: string | null
  /** The agent marked it as its suggestion, or it is the first allow of an approval. */
  recommended: boolean
  intent: PodAskOptionIntent
}

export type PodPromptState = 'pending' | 'answered' | 'cancelled'

export type PodTextMessage = {
  itemHeading?: string
  kind: 'text'
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number | null
  /** The assistant is still writing this row. */
  streaming: boolean
}

export type PodImageMessage = {
  itemHeading?: string
  kind: 'image'
  id: string
  role: 'user' | 'assistant'
  /** Host path of the image, when the journal names one. */
  path: string | null
  /** A local preview (data: or file: URI) for images this phone just sent. */
  previewUri: string | null
  at: number | null
}

export type PodVisualSource = { kind: 'file'; path: string } | { kind: 'code'; html: string }

export type PodVisualMessage = {
  itemHeading?: string
  source?: PodVisualSource
  kind: 'visual'
  id: string
  /** Bare file name in the chat's folder, as `::orca-visual{file=…}` named it. */
  file: string
  title: string | null
  at: number | null
}

export type PodAskQuestion = {
  id: string
  question: string
  header: string | null
  options: PodAskOption[]
  multiSelect: boolean
  /** The agent also takes a typed answer (`freeTextQuestionId`). */
  allowsFreeText: boolean
  /** The host accepts an empty typed answer. */
  allowEmpty?: boolean
  skippable: boolean
}

export type PodAskMessage = {
  kind: 'ask'
  id: string
  /** Journal item id and revision: the compare-and-set the host checks on answer. */
  itemId: string
  revision: number
  questions: PodAskQuestion[]
  state: PodPromptState
  /** Option ids picked, per question id, once answered. */
  answered: Readonly<Record<string, readonly string[]>>
  /** The words typed as an answer, per question id; absent when none were. */
  answeredText?: Readonly<Record<string, string>>
  answeredAttachments?: Readonly<Record<string, readonly string[]>>
  at: number | null
}

export type PodApprovalMessage = {
  kind: 'approval'
  id: string
  itemId: string
  revision: number
  title: string
  toolName: string | null
  detail: string | null
  description?: string
  /** Only a plan's detail is Markdown. Commands and tool input are shown as written. */
  detailProse: boolean
  options: PodAskOption[]
  /** The decline option also carries words to the agent. */
  declineTakesFeedback: boolean
  state: PodPromptState
  selectedOptionId: string | null
  /** The words sent with a decline; absent when none were. */
  feedback?: string
  at: number | null
}

/** One of the bot's items waiting on the owner (Needs you), answered with a comment on the item. */
export type PodItemAskMessage = {
  kind: 'item-ask'
  id: string
  itemUid: string
  itemNumber: number
  itemTitle: string
  /** The chat the item sits in (its `itemsChatId`), null when the host didn't say. */
  chatId: string | null
  /** The ask's event id: the comment names it (`questionId`), so a newer ask refuses a stale answer. */
  askId: string
  /** The ask's context above its questions. */
  context: string | null
  visuals?: PodVisualMessage[]
  /** Every question line of the ask, in order; `openLines` are the ones still unanswered. */
  lines: {
    question: string
    replies: { label: string; detail: string | null; recommended: boolean }[]
    multi: boolean
  }[]
  openLines: number[]
  /** The open lines as cards draw them: question id = the line's index, option id = the reply's index. */
  questions: PodAskQuestion[]
  /** Images the ask's comment carries, by host path. */
  images: { path: string; name: string }[]
  state: PodPromptState | 'ended-unknown'
  answered: Readonly<Record<string, readonly string[]>>
  answeredText?: Readonly<Record<string, string>>
  at: number | null
}

export type PodPromptMessage = PodAskMessage | PodApprovalMessage | PodItemAskMessage

export type PodMessage =
  | PodBotCardMessage
  | PodTextMessage
  | PodImageMessage
  | PodVisualMessage
  | PodPromptMessage

/** The bot turn a reply row belongs to, as the journal tells it before the chat hides quiet words:
 *  still `running`; `answered` by its last text row (`answerId`); `quiet` when that last row is
 *  one the chat never shows (NO_REPLY), so the turn said nothing; or `stopped` when the turn ended
 *  short (interrupted, unverifiable, or completed as cancelled, failed or superseded), so what it
 *  said was progress toward an answer it never gave. `guessed` when no record of the turn, no word
 *  from the host and nothing the chat saw tells how it ended, so its rows alone do (history opened
 *  with the turn's record off the page). */
export type PodReplyTurn = {
  id: string
  end: 'running' | 'answered' | 'quiet' | 'stopped'
  answerId: string | null
  guessed?: true
}

export type PodTranscript = {
  /** Only the live tail, cleared by every host snapshot. */
  arrival?: { id: string; from: number }
  chatId: string
  /** The runtime fence from the latest snapshot; writes need it. Null until the first snapshot. */
  fence: number | null
  messages: PodMessage[]
  /** A turn is running. */
  replying: boolean
  /** The host ended the stream (session closed or replaced). */
  ended: boolean
  /** The turn of each bot text row shown, by row id. Absent where turns are unknown (the demo
   *  host); a row missing from it belongs to no turn the journal names. */
  replyTurns?: ReadonlyMap<string, PodReplyTurn>
}

export type PodConnectionPath = 'direct' | 'relay' | 'mock' | 'unknown'

export type PodHostLink = {
  hostId: string
  name: string
  path: PodConnectionPath
  state: 'connected' | 'connecting' | 'disconnected'
  connectionDetail?: 'reconnecting' | 'auth-failed'
  /** Which connection the transport is on: it moves on a switch even when path and state stay. */
  epoch?: number
}

export type PodImageDraft = {
  id: string
  name: string
  /** Raw base64 without a data: prefix. */
  base64: string
  previewUri: string | null
  committed?: { hostId: string; chatId: string; path: string }
}

/** What a visit to the photo picker brought back: the pictures read, and why the rest failed. */
export type PodPickedImages = { images: PodImageDraft[]; failure?: string }
export type PodPickerState = 'idle' | 'attaching' | 'other-chat'

/** What the person picked on a prompt card. */
export type PodPromptPick = {
  /** Option ids per question id for an ask; the single decision for an approval under `decision`. */
  optionIds: Readonly<Record<string, readonly string[]>>
  /** Typed answer per question id, for questions that take one. */
  freeText?: Readonly<Record<string, string>>
  /** Words sent with a decline. */
  feedback?: string
}

export type PodWriteOutcome =
  | { status: 'accepted' }
  | { status: 'rejected'; message: string; expiredImagePaths?: readonly string[] }
  /** The host may or may not have applied it (delivery unknown). */
  | { status: 'unknown' }

export type PodVisualRead =
  | { kind: 'ready'; html: string; hasLocalImages?: boolean }
  | {
      kind: 'unavailable'
      reason: 'refused' | 'unreachable' | 'too-large' | 'no-workspace' | 'attachment' | 'session'
    }

export type PodNeedsYouRow = {
  itemUid: string
  itemNumber: number
  itemTitle: string
  chat: { id: string; title: string | null; gone: boolean }
  gist: string | null
  hasLines: boolean
  lastActivityAt: number
}
