// What of a chat's rows is the conversation itself: the words a person sent and the words the bot
// wrote for them. Everything Orca puts into a bot's chat for the agent alone stays out: other
// agents' mail (item, worker and hand-off mail), Orca's own turns (a bot's creation, an automation's
// run, a card's answer), the notes Orca writes around a person's words, and the bot's `NO_REPLY`.
// The host's own fields decide first (`from`, `origin`, `typedBy`); only a row that carries none of
// them is read as text, by the shapes the host writes (see `src/main/bots` and the mailbox's
// `message-formatting.ts`). Pure, so every rule is unit-tested.
import {
  withoutPendingNativeChatVisualDirectiveTail,
  withoutNativeChatVisualDirectiveLines
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import {
  isQuietBotResult,
  quietBotAnswer,
  quietBotResultText
} from '../../../../src/shared/bot-quiet-result'
import { connectorMessageShownText } from '../../../../src/shared/connector-asker-prompt'
import { isKnownHarnessInjectedUserTurnText } from '../../../../src/shared/agent-session/journal/harness-injected-user-turns'
import { readAgentMessageSource } from '../../../../src/shared/agent-session/journal/agent-session-message-source'
import type { AgentJournalMessageItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { tookOverGoalBlocks } from '../../../../src/shared/native-chat/took-over-notice'
import type { NativeChatBlock } from '../../../../src/shared/native-chat/native-chat-types'

/** A line Orca writes for the agent: its notes, rule and memory updates, and the mail rule. */
const ORCA_LINE =
  /^\[(?:Orca(?: rules update| event)?: |Orca agent "|Your (?:SOUL\.md|MEMORY\.md|memory\/ topic files) |Agent mail\. |The skills from your linked projects, |You have no skills from linked projects now; )/
/** A note whose own text follows it unmarked, as paragraphs of its own. */
const RULES_UPDATE = /^\[Orca rules update: /
const FIRST_RUN = /^\[Orca: you are in your first run /
/** The linked projects' skills, listed unmarked under their note (`bot-turn-linked-skills.ts`). */
const SKILLS_UPDATE = /^\[The skills from your linked projects, /
const SKILLS_HEADING = '## Skills from linked projects'
const SKILLS_INTRO = /^Skills from .+: use them to /
const SKILLS_NAMED_ROW = /^- [^:]+: \S/
const SKILLS_INDEX = /^These are not loaded as your skills\. /
const SOUL_UPDATE = /^\[Your SOUL\.md was updated/m
/** The name line and the sections a rules update carries after its note. */
const RULES_NAME_LINE = /^Your name is .+\. If SOUL\.md names you differently, use .+\.$/
const RULES_HEADING = /^## (?:Tools|Rules|First run)$/
/** `──── From: WORKER (worker) (worker_done) ────`: the first line of a mail. */
const MAIL_HEADER = /^─{4} From: .+ \([a-z_]+\) ─{4}$/
/** The rule under a mail. */
const MAIL_END = /^─{20,}$/
/** A mail the agent is only pointed at, and the older wrapper around several mails. */
const MAIL_POINTER = /^You have \d+ (?:new )?orchestration messages?\b/
const MAIL_WRAPPER = /^--- Orchestration Messages \(\d+\) ---$/
const FENCE_OPEN = /^<{3,}$/

/** The same shapes on a list's one-line preview, where the host has joined the lines. */
const ORCA_PREVIEW =
  /^(?:─{4} From: .*? \([a-z_]+\) ─{4}(?: |$)|\[Orca: |\[Orca rules update: |\[Orca event: |\[Orca agent "|\[Your (?:SOUL\.md was updated|MEMORY\.md changed|memory\/ topic files changed)|\[Agent mail\. |\[The skills from your linked projects, |\[You have no skills from linked projects now; |You have \d+ (?:new )?orchestration messages?(?: \(|\.| after delivery )|--- Orchestration Messages \(\d+\) ---)/
const JAPANESE_QUIET_END = /([。！？])[ \t]+(\S+)$/u

/** The line after a fenced run that opens at `open`; the end of the text when it never closes. */
function afterFence(lines: readonly string[], open: number): number {
  const close = lines.indexOf('>'.repeat((lines[open] ?? '').length), open + 1)
  return close === -1 ? lines.length : close + 1
}

function skipBlank(lines: readonly string[], from: number): number {
  let index = from
  while (index < lines.length && (lines[index] ?? '').trim() === '') {
    index += 1
  }
  return index
}

/** The line after the paragraph at `from`, with any fenced run inside it taken whole. */
function afterParagraph(lines: readonly string[], from: number): number {
  let index = from
  while (index < lines.length && (lines[index] ?? '').trim() !== '') {
    index = FENCE_OPEN.test(lines[index] ?? '') ? afterFence(lines, index) : index + 1
  }
  return index
}

/** The paragraph start of the next line Orca wrote at or after `from`; -1 when there is none. */
function nextOrcaBlock(lines: readonly string[], from: number): number {
  let index = skipBlank(lines, from)
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (
      ORCA_LINE.test(line) ||
      MAIL_HEADER.test(line) ||
      MAIL_WRAPPER.test(line) ||
      MAIL_POINTER.test(line)
    ) {
      return index
    }
    index = skipBlank(lines, afterParagraph(lines, index))
  }
  return -1
}

/** Past a rules update's own text: the name line, then each section's heading and its list. */
function afterRulesText(lines: readonly string[], from: number): number {
  let index = skipBlank(lines, from)
  if (RULES_NAME_LINE.test(lines[index] ?? '')) {
    index = skipBlank(lines, index + 1)
  }
  while (RULES_HEADING.test(lines[index] ?? '')) {
    const list = skipBlank(lines, index + 1)
    let end = list
    while (end < lines.length && (lines[end] ?? '').startsWith('- ')) {
      end += 1
    }
    // A heading with no list under it is not Orca's section.
    if (end === list) {
      break
    }
    index = skipBlank(lines, end)
  }
  return index
}

/** Past a skills note's own text: its heading, how to use them, the names and the index. */
function afterSkillsText(lines: readonly string[], from: number): number {
  let index = skipBlank(lines, from)
  if (lines[index] !== SKILLS_HEADING) {
    return index
  }
  index = skipBlank(lines, index + 1)
  if (SKILLS_INTRO.test(lines[index] ?? '')) {
    index = skipBlank(lines, afterParagraph(lines, index))
  }
  const named = afterParagraph(lines, index)
  if (named > index && lines.slice(index, named).every((line) => SKILLS_NAMED_ROW.test(line))) {
    index = skipBlank(lines, named)
  }
  if (SKILLS_INDEX.test(lines[index] ?? '')) {
    index = skipBlank(lines, afterParagraph(lines, index))
  }
  return index
}

/**
 * The line after the block Orca wrote at `at` (a mail or one of its notes), or `at` itself when the
 * line is not Orca's. A note reaches to the end of its paragraph, with the rows or fenced data
 * under it; a rules update or a skills list whose text follows unmarked reaches to the next
 * line Orca wrote, since a person's words are always the last part of what Orca sends.
 */
function afterOrcaBlock(lines: readonly string[], at: number): number {
  const line = lines[at] ?? ''
  if (MAIL_WRAPPER.test(line)) {
    // The wrapper closes after its last banner, not at an ordinary Markdown rule in a body.
    let close = -1
    for (let index = at + 1; index < lines.length; index += 1) {
      if (MAIL_WRAPPER.test(lines[index] ?? '')) {
        break
      }
      if (lines[index] === '---' && MAIL_END.test(lines[index - 1] ?? '')) {
        close = index
      }
    }
    return close >= 0 ? close + 1 : skipBlank(lines, at + 1)
  }
  if (MAIL_POINTER.test(line)) {
    return at + 1
  }
  if (MAIL_HEADER.test(line)) {
    let end = -1
    for (let index = at + 1; index < lines.length; index += 1) {
      const candidate = lines[index] ?? ''
      if (MAIL_HEADER.test(candidate) || MAIL_WRAPPER.test(candidate)) {
        break
      }
      if (MAIL_END.test(candidate)) {
        end = index
      }
    }
    return end === -1 ? lines.length : end + 1
  }
  if (!ORCA_LINE.test(line)) {
    return at
  }
  const end = afterParagraph(lines, at)
  const skills = SKILLS_UPDATE.test(line)
  if (!skills && !RULES_UPDATE.test(line) && !FIRST_RUN.test(line)) {
    return end
  }
  const next = nextOrcaBlock(lines, end)
  if (next !== -1) {
    return next
  }
  return skills ? afterSkillsText(lines, end) : afterRulesText(lines, end)
}

/** Remove legacy SOUL text up to the next known notice, carrying an open update across blocks. */
function stripSoulUpdates(lines: string[], insideSoul: boolean): boolean {
  let start = insideSoul ? 0 : lines.findIndex((line) => SOUL_UPDATE.test(line))
  while (start !== -1) {
    let end = nextOrcaBlock(lines, insideSoul ? start : afterParagraph(lines, start))
    if (end === -1) {
      lines.length = start
      return true
    }
    while (!SOUL_UPDATE.test(lines[end] ?? '')) {
      const next = afterOrcaBlock(lines, end)
      if (next === end) {
        break
      }
      end = skipBlank(lines, next)
    }
    lines.splice(start, end - start)
    insideSoul = false
    start = lines.findIndex((line) => SOUL_UPDATE.test(line))
  }
  return false
}

/**
 * A person's words out of text that may carry what Orca wrote around them: the blocks Orca put
 * ahead (its notes, a mail) and the notes it put after are dropped, and what is left is theirs.
 * Text that does not open or close with a line of Orca's comes back as it is, square brackets and
 * all; '' means nothing in it was a person's.
 */
export function podPersonWords(text: string): string {
  return readPersonWords(text, false).text
}

function readPersonWords(text: string, insideSoul: boolean) {
  const lines = text.split(/\r?\n/)
  const originalLength = lines.length
  const soulContinues = stripSoulUpdates(lines, insideSoul)
  let start = skipBlank(lines, 0)
  for (;;) {
    const next = afterOrcaBlock(lines, start)
    if (next === start) {
      break
    }
    start = skipBlank(lines, next)
  }
  let end = lines.length
  for (;;) {
    while (end > start && (lines[end - 1] ?? '').trim() === '') {
      end -= 1
    }
    // The last paragraph, when all of it is one note of Orca's.
    let open = end
    while (open > start && (lines[open - 1] ?? '').trim() !== '') {
      open -= 1
    }
    const note =
      open < end &&
      ORCA_LINE.test(lines[open] ?? '') &&
      (lines[end - 1] ?? '').trimEnd().endsWith(']')
    if (!note) {
      break
    }
    end = open
  }
  return {
    text: start === 0 && end === originalLength ? text : lines.slice(start, end).join('\n'),
    soulContinues
  }
}

function typedByPerson(body: AgentJournalMessageItem): boolean {
  return body.typedBy?.by === 'host' || body.typedBy?.by === 'device'
}

const NOTHING: readonly null[] = []

/**
 * A user-role row as the chat draws it: each of its blocks in place, null where the block is not a
 * person's. Nothing at all when the row is not a person's (another agent's mail or Task, one of
 * Orca's own turns, harness machinery). Pictures a person sent stay even with no words beside them.
 */
export function podPersonBlocks(
  body: AgentJournalMessageItem
): readonly (NativeChatBlock | null)[] {
  // Nobody typed an idle compaction, and mail is never a person's words.
  if (body.command?.idle || readAgentMessageSource(body.from) !== undefined) {
    return NOTHING
  }
  switch (body.origin) {
    case 'automation-run':
    case 'bot-created':
    case 'card-answer':
      return NOTHING
    case 'took-over':
      // The owner's goal is theirs; the turn's text is the agent's context.
      return tookOverGoalBlocks(body) ?? NOTHING
    case undefined:
    case 'connector':
      break
  }
  if (body.typedBy?.by === 'agent' && body.origin !== 'connector') {
    return NOTHING
  }
  // What a person typed at a computer or phone is journaled as typed: nothing in it is Orca's.
  if (typedByPerson(body) && body.origin === undefined) {
    return body.blocks
  }
  const words = body.blocks
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim()
  if (isKnownHarnessInjectedUserTurnText(words)) {
    return NOTHING
  }
  let insideSoul = false
  return body.blocks.map((block) => {
    if (block.type !== 'text') {
      return block
    }
    // A message Orca delivered from Slack, GitHub or Linear shows as its asker's words alone.
    const asked = body.origin === 'connector' ? connectorMessageShownText(block.text) : null
    if (asked !== null) {
      return !asked.trim() ? null : asked === block.text ? block : { ...block, text: asked }
    }
    if (body.typedBy?.by === 'agent') {
      return null
    }
    const { text, soulContinues } = readPersonWords(block.text, insideSoul)
    insideSoul = soulContinues
    return !text.trim() ? null : text === block.text ? block : { ...block, text }
  })
}

/**
 * The bot's words as the chat draws them, by the official chat's rule for a bot's answer: a reply
 * that is only the quiet marker draws nothing (null), a marker left at either end of a real reply
 * is dropped, and while the reply is still arriving what may yet turn out to be the marker waits.
 */
export function podBotWords(text: string, streaming: boolean): string | null {
  const answer = quietBotAnswer(trimJapaneseQuietEnd(text), {
    botAnswer: true,
    streaming,
    inAutomationTurn: false,
    inActingTurn: false
  })
  if (answer.quiet || !answer.words.trim()) {
    return null
  }
  const visible = answer.words === text ? text : answer.words.trim()
  return (streaming ? withoutPendingNativeChatVisualDirectiveTail(visible) : visible) || null
}

/**
 * A list row's one-line preview as it may be shown: null when the last thing said was the bot's
 * quiet marker or something Orca wrote for the agent (the host joins the lines, so what a person
 * said after a note of Orca's can no longer be told apart).
 */
export function podShownPreview(preview: string | null | undefined): string | null {
  const words = quietBotResultText(trimJapaneseQuietEnd(preview ?? '')).trim()
  if (!words || ORCA_PREVIEW.test(words) || isKnownHarnessInjectedUserTurnText(words)) {
    return null
  }
  return withoutNativeChatVisualDirectiveLines(words).trim() || null
}

function trimJapaneseQuietEnd(text: string): string {
  const match = JAPANESE_QUIET_END.exec(text.trimEnd())
  return match && isQuietBotResult(match[2]!) ? text.slice(0, match.index + 1) : text
}
