import { describe, expect, it } from 'vitest'
import { preparePodAvatar } from '../core/pod-avatar-upload'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodAskMessage, PodTranscript } from '../core/pod-chat-model'
import { createMockPodChat } from './mock-pod-chat'

describe('createMockPodChat', () => {
  it('streams a reply after a send, ending with a settled message', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0, now: () => 1_000_000 })
    const views: PodTranscript[] = []
    pod.openTranscript(
      'notes:home',
      (view) => views.push(view),
      () => {}
    )
    await pod.send('notes:home', { text: 'まとめて', imagePaths: [] })
    expect(views.some((view) => view.messages.at(-1)?.kind === 'text' && view.replying)).toBe(true)
    const last = views.at(-1)
    expect(last?.replying).toBe(false)
    expect(last?.messages.at(-1)).toMatchObject({ role: 'assistant', streaming: false })
  })

  it('answers an A/B/C card and clears the bot from 要確認', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const before = (await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou ?? 0
    expect(before).toBeGreaterThan(0)
    let ask: PodAskMessage | undefined
    pod.openTranscript(
      'release:home',
      (view) => {
        ask = view.messages.find((message): message is PodAskMessage => message.kind === 'ask')
      },
      () => {}
    )
    expect(ask?.state).toBe('pending')
    await pod.answer('release:home', ask!, podTapPick(ask!, 'a'))
    expect(ask?.state).toBe('answered')
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(before - 1)
  })

  it('shows an uploaded screenshot in the chat it was sent to', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const views: PodTranscript[] = []
    pod.openTranscript(
      'research:home',
      (view) => views.push(view),
      () => {}
    )
    const path = await pod.uploadImage('research:home', {
      name: 'shot.png',
      base64: 'iVBORw0KGgo='
    })
    await pod.send('research:home', { text: '', imagePaths: [path] })
    const image = views
      .flatMap((view) => view.messages)
      .find((message) => message.kind === 'image' && message.role === 'user')
    expect(image).toMatchObject({
      role: 'user',
      path,
      previewUri: 'data:image/png;base64,iVBORw0KGgo='
    })
  })

  it('opens a new chat that the thread list then includes', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const chatId = await pod.startThread('budget')
    expect((await pod.listThreads('budget')).map((thread) => thread.chatId)).toContain(chatId)
  })

  it('lists a Bot item waiting in Home, answers it, and drops it from 要確認', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const before = (await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou ?? 0
    const [item] = await pod.listItemAsks('release', 'release:home')
    expect(item).toMatchObject({ kind: 'item-ask', itemNumber: 12, state: 'pending' })
    expect(await pod.listItemAsks('release', 'release:t2')).toEqual([])
    await expect(pod.answer('release:home', item!, podTapPick(item!, '0'))).resolves.toEqual({
      status: 'accepted'
    })
    expect(await pod.listItemAsks('release', 'release:home')).toEqual([])
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(before - 1)
  })

  it('reads the demo host images and nothing else', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    expect(await pod.readImage('/demo/research/hosting-chart.png', 'ws-research')).toMatch(
      /^data:image\/png;base64,iVBORw0KGgo/
    )
    expect(await pod.readImage('/demo/research/missing-export.png', 'ws-research')).toBeNull()
  })

  it('ends an image read the screen left with null', async () => {
    const pending: Array<() => void> = []
    const pod = createMockPodChat({ schedule: (run) => pending.push(run) })
    const leaving = new AbortController()
    const read = pod.readImage('/demo/research/hosting-chart.png', 'ws-research', leaving.signal)
    leaving.abort()
    await expect(read).resolves.toBeNull()
    pending.forEach((run) => run())
  })

  it("times the demo item's card at its ask", async () => {
    const pod = createMockPodChat({ streamDelayMs: 0, now: () => 10_000_000 })
    const [card] = await pod.listItemAsks('release', 'release:home')
    expect(card?.at).toBe(10_000_000 - 3 * 60_000)
  })

  it('shows a host-shaped chat as only what the person and the bot said, and no quiet preview', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    let view: PodTranscript | undefined
    pod.openTranscript(
      'triage:home',
      (next) => {
        view = next
      },
      () => {}
    )
    const said = (view?.messages ?? []).map((message) =>
      message.kind === 'text' ? message.text : message.kind
    )
    expect(said).toEqual([
      '今週の未処理タスクをまとめて',
      expect.stringContaining('未処理は **3 件** です。'),
      expect.stringContaining('沈黙するときは NO_REPLY とだけ返す決まりですが'),
      '[ヘルプ] 会話の検索方法を教えて',
      '[メモ] 明日の朝までに確認お願いします',
      '承知しました。明日の朝までに確認して、ここで報告します。',
      'image',
      'グラフを受け取りました。数字を表に起こしておきます。',
      '完了しました。'
    ])
    const everything = JSON.stringify(view?.messages)
    for (const hidden of ['From:', 'Payload', '[Orca:', 'Agent mail', 'Subject:']) {
      expect(everything).not.toContain(hidden)
    }
    expect((await pod.listBots()).find((bot) => bot.id === 'triage')?.preview).toBe(
      '完了しました。'
    )
    const triage = await pod.listThreads('triage')
    expect(triage.find((thread) => thread.home)?.preview).toBe('完了しました。')
    expect(triage.find((thread) => thread.chatId === 'triage:mail')?.preview).toBeNull()
  })

  it('keeps an uploaded picture under the type its bytes are', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64')
    const path = await pod.uploadImage('notes:home', { name: 'image.jpg', base64: jpeg })
    expect(await pod.readImage(path, null)).toBe(`data:image/jpeg;base64,${jpeg}`)
  })

  it('lists desktop avatars and answers the demo pictures as the host would', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const bots = await pod.listBots()
    const avatarOf = (id: string) => bots.find((bot) => bot.id === id)?.avatar
    expect(avatarOf('ops')).toMatch(/^upload:/)
    expect(avatarOf('notes')).toMatch(/^upload:/)
    expect(avatarOf('writer')).toBe('📝')
    expect(avatarOf('planner')).toBe('mascot:A1')
    expect(avatarOf('release')).toBeUndefined()
    // An upload lends the bot its colour: the host set none.
    expect(bots.find((bot) => bot.id === 'ops')?.avatarColor).toBeNull()
    const looks = await Promise.all(
      ['ops', 'research', 'notes', 'design'].map(async (id) => {
        const uri = await pod.readBotAvatar?.(id)
        return uri ? preparePodAvatar(uri) : null
      })
    )
    expect(looks.map((look) => look && [look.tone, look.opaque])).toEqual([
      ['mid', false],
      ['mid', false],
      ['light', false],
      ['mid', true]
    ])
    await expect(pod.readBotAvatar?.('release')).resolves.toBeNull()
  })
})

it('preserves deleted items and routes a reply to Home', async () => {
  const pod = createMockPodChat({ needs: 'elsewhere', streamDelayMs: 0 })
  const count = async () => (await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou
  const views: PodTranscript[] = []
  pod.openTranscript(
    'release:home',
    (v) => views.push(v),
    () => {}
  )
  expect(await count()).toBe(5)
  await pod.deleteThread?.('release:hotfix')
  expect(await count()).toBe(5)
  const rows = await pod.listNeedsYou('release', null)
  expect(rows.filter((r) => r.chat.gone).map((r) => r.itemNumber)).toEqual([21, 14])
  const item = (await pod.listItemAsks('release', null)).find((ask) => ask.itemNumber === 21)!
  expect(await pod.answer('release:gone-1', item, podTapPick(item, '1'))).toEqual({
    status: 'accepted'
  })
  expect(views.at(-1)?.messages.at(-1)).toMatchObject({ text: expect.stringContaining('#21') })
  expect(await count()).toBe(4)
})
