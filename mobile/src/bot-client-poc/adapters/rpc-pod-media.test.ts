import { describe, it, expect } from 'vitest'
import { fakeRpcClient, type FakeRpcReplies } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChatLists } from './rpc-pod-chat-lists'
import { createPodMediaReader } from './rpc-pod-media'

const revision = 'abcdef0123456789'
const data = 'data:image/png;base64,YWJj'
const image = { ok: true, revision, offset: 0, sizeBytes: 3, mimeType: 'image/png', base64: 'YWJj' }
const store = '/host/agent-session-attachments/00000000-0000-4000-8000-000000000001'
const details = '/proposals/案内.html'
function reader(replies: FakeRpcReplies) {
  const { client, calls } = fakeRpcClient(replies)
  const media = createPodMediaReader(client, [])
  return {
    ...media,
    calls,
    open: (path: string) =>
      media.readVisual('chat', 'details.html', undefined, { kind: 'file', path }, 'ws')
  }
}

describe('host media boundaries', () => {
  it('uses the listed folder or the matching chat location for both HTML and home-relative images', async () => {
    const folder = '00000000-0000-4000-8000-000000000002'
    const chart = '/Users/person/Desktop/chart.png'
    const { client } = fakeRpcClient(
      {
        'bots.list': () => ({
          botsEnabled: true,
          hideBotCreatedWorkspaces: false,
          bots: [folder, null].map((folderWorkspaceId, i) => ({
            id: String(i),
            name: 'Research',
            folder: 'research',
            folderWorkspaceId,
            agent: 'claude',
            paused: false,
            avatar: null,
            chatSessionId: 'chat',
            notifications: { needsPermission: false, taskComplete: false, couldNotFinish: false },
            members: [],
            slack: null,
            linear: null,
            github: null,
            google: false
          }))
        }),
        'orchestration.partyLocation': () => ({
          location: { kind: 'chat', sessionId: 'chat', worktreeId: `folder:${folder}` }
        }),
        'files.resolveTerminalPath': (params) =>
          params &&
          typeof params === 'object' &&
          'pathText' in params &&
          params.pathText === details
            ? { exists: true, absolutePath: details, relativePath: '案内.html' }
            : {
                exists: true,
                absolutePath: chart,
                openTarget: { kind: 'absolute-file', absolutePath: chart, grantId: 'unused' }
              },
        'files.read': () => ({ content: '<p>details</p>' }),
        'files.readChatImage': (params) => ({
          isImage:
            !!params && typeof params === 'object' && 'path' in params && params.path === chart,
          mimeType: 'image/png',
          content: 'YWJj'
        })
      },
      folder
    )
    const bots = await createRpcPodChatLists(client).listBots()
    expect(bots.map((bot) => bot.workspaceId)).toEqual([`folder:${folder}`, null])
    const media = createPodMediaReader(client)
    const open = (chat: string, workspace: string | null) =>
      media.readVisual(chat, '案内.html', undefined, { kind: 'file', path: details }, workspace)
    for (const { workspaceId } of bots) {
      expect(await open('chat', workspaceId)).toMatchObject({
        kind: 'ready',
        html: '<p>details</p>'
      })
      expect(await media.readImage(chart, workspaceId, undefined, 'chat')).toBe(data)
      expect(await media.readImage('~/Desktop/chart.png', workspaceId, undefined, 'chat')).toBe(
        data
      )
    }
    expect(await open('another-chat', null)).toEqual({
      kind: 'unavailable',
      reason: 'no-workspace'
    })
    expect(await open('chat', folder)).toEqual({ kind: 'unavailable', reason: 'refused' })
  })
  it('distinguishes a refused attachment from a disconnected host', async () => {
    const file = `${store}/a.html`
    const { client } = fakeRpcClient({})
    const open = () =>
      createPodMediaReader(client).readVisual('chat', 'a.html', undefined, {
        kind: 'file',
        path: file
      })
    expect(await open()).toEqual({ kind: 'unavailable', reason: 'attachment' })
    client.getState = () => 'disconnected'
    expect(await open()).toEqual({ kind: 'unavailable', reason: 'unreachable' })
  })
  it('embeds a relative scratch image before rendering an inline visual', async () => {
    const { readVisual } = reader({
      'agentSession.readVisual': () => ({ ok: true, revision, html: '<img src="shot.png">' }),
      'agentSession.readVisualImage': () => image
    })
    expect(await readVisual('chat', 'proposal.html')).toMatchObject({
      kind: 'ready',
      hasLocalImages: true,
      html: expect.stringContaining(data)
    })
  })
  it('assembles a host image larger than one reply, rejecting inconsistent pages', async () => {
    const read = (changed: boolean) =>
      reader({
        'agentSession.readVisualImage': (p) => {
          const more = p && typeof p === 'object' && 'offset' in p && p.offset
          return {
            ...image,
            sizeBytes: 6,
            offset: more ? 3 : 0,
            base64: more ? 'ZGVm' : 'YWJj',
            revision: changed && more ? '1234567890abcdef' : revision
          }
        }
      }).readImage('file:///proposals/chart.png', 'ws', undefined, 'chat')
    expect(await read(false)).toBe('data:image/png;base64,YWJjZGVm')
    expect(await read(true)).toBeNull()
  })
  it('falls back to a workspace SVG preview without spending an absolute-file grant for an automatic load', async () => {
    const attempt = (outside: boolean) =>
      reader({
        'files.resolveTerminalPath': () => ({
          exists: true,
          absolutePath: '/work/chart.svg',
          relativePath: 'chart.svg',
          openTarget: outside
            ? { kind: 'absolute-file', grantId: 'grant', absolutePath: '/work/chart.svg' }
            : undefined
        }),
        'files.readPreview': () => ({
          isImage: true,
          mimeType: 'image/svg+xml',
          content: 'PHN2Zy8+'
        }),
        'files.readTerminalArtifactPreview': () => ({
          isImage: true,
          mimeType: 'image/svg+xml',
          content: 'PHN2Zy8+'
        })
      }).readImage('/work/chart.svg', 'ws', undefined, 'chat')
    expect(await attempt(false)).toBe('data:image/svg+xml;base64,PHN2Zy8+')
    expect(await attempt(true)).toBeNull()
  })
  it('resolves a linked workspace page and its local images against the file directory', async () => {
    const { open, calls } = reader({
      'files.resolveTerminalPath': () => ({
        exists: true,
        worktree: 'second',
        absolutePath: details,
        relativePath: '案内.html'
      }),
      'files.read': () => ({ content: '<img src="images/a.png"><img src="file:///tmp/b.png">' }),
      'agentSession.readVisualImage': () => image
    })
    const result = await open(details)
    expect(result).toMatchObject({ kind: 'ready', hasLocalImages: true })
    expect(result.kind === 'ready' && result.html.split(data)).toHaveLength(3)
    expect(calls.find((call) => call.method === 'files.read')?.params).toMatchObject({
      worktree: 'id:second',
      relativePath: '案内.html'
    })
    expect(
      calls
        .filter((call) => call.method === 'agentSession.readVisualImage')
        .map((call) => call.params)
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: '/proposals/images/a.png' }),
        expect.objectContaining({ src: '/tmp/b.png' })
      ])
    )
  })
  it('requires a host grant for external HTML and never shows truncated markup', async () => {
    const page = (grantId?: string, truncated = false) =>
      reader({
        'files.resolveTerminalPath': () => ({
          exists: true,
          openTarget: { kind: 'absolute-file', absolutePath: details, grantId }
        }),
        'files.readTerminalArtifact': () => ({ content: '<h1>案内</h1>', truncated })
      }).open(details)
    expect(await page('grant')).toEqual({
      kind: 'ready',
      html: '<h1>案内</h1>',
      hasLocalImages: false
    })
    expect(await page()).toEqual({ kind: 'unavailable', reason: 'refused' })
    expect(await page('grant', true)).toEqual({ kind: 'unavailable', reason: 'too-large' })
  })
  it('reads an immutable attachment image and UTF-8 HTML from the attachment store', async () => {
    const html = '<p>比較表</p>'
    const bytes = Buffer.from(html)
    const { open, readImage } = reader({
      'status.get': () => ({ capabilities: ['native-chat.text-attachment-read.v1'] }),
      'agentSessionAttachment.read': () => ({
        isImage: true,
        mimeType: 'image/png',
        content: 'YWJj'
      }),
      'agentSessionAttachment.readTextChunk': (p) => {
        if (
          !p ||
          typeof p !== 'object' ||
          !('offset' in p) ||
          typeof p.offset !== 'number' ||
          !('length' in p) ||
          typeof p.length !== 'number'
        ) {
          throw new Error('Invalid range')
        }
        const { offset, length } = p
        const segment = bytes.subarray(offset, offset + length)
        return {
          size: bytes.length,
          snapshot: 'a'.repeat(64),
          contentBase64: segment.toString('base64'),
          bytesRead: segment.length,
          eof: offset + segment.length === bytes.length
        }
      }
    })
    expect(await readImage(`${store}/a.png`, null)).toBe(data)
    expect(await open(`${store}/comparison.html`)).toEqual({
      kind: 'ready',
      html,
      hasLocalImages: false
    })
  })
  it('replaces cached attachment bytes with a fresh host read on explicit retry', async () => {
    let content = 'YWJj'
    const { readImage } = reader({
      'agentSessionAttachment.read': () => ({ isImage: true, mimeType: 'image/png', content })
    })
    const path = `${store}/photo.png`
    expect(await readImage(path, null)).toBe(data)
    content = 'ZGVm'
    expect(await readImage(path, null, undefined, 'chat', true)).toBe('data:image/png;base64,ZGVm')
  })

  it('keeps the rest of a fenced page on missing images and stops on cancellation', async () => {
    const { readVisual } = reader({})
    const code = { kind: 'code' as const, html: '<p>案内</p><img src="/tmp/missing.png">' }
    expect(await readVisual('chat', 'HTML', undefined, code)).toMatchObject({
      kind: 'ready',
      hasLocalImages: true,
      html: expect.stringContaining('<p>案内</p>')
    })
    const controller = new AbortController()
    controller.abort()
    expect(await readVisual('chat', 'HTML', controller.signal, code)).toEqual({
      kind: 'unavailable',
      reason: 'unreachable'
    })
  })
})
