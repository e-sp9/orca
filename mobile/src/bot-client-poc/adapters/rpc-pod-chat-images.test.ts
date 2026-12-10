// A picture's way from the composer's draft to the host: the upload's start, parts and commit, then
// the send that names the stored path. Every call is one of the official typed operations.
import { assert, describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BASE64_CHARS,
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES
} from '../../../../src/shared/agent-session/agent-session-attachments'
import { podImageDraft } from '../core/pod-image-fit'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from './rpc-pod-chat'

const UPLOAD_ID = '00000000-0000-4000-8000-000000000001'
const STORED = `/host/agent-session-attachments/${UPLOAD_ID}/image.png`

function pngBase64(size: number): string {
  const all = new Uint8Array(size)
  all.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.from(all).toString('base64')
}

function uploadReplies(extra: Record<string, (params: unknown) => unknown> = {}) {
  return {
    'agentSessionAttachment.uploadStart': () => ({ uploadId: UPLOAD_ID }),
    'agentSessionAttachment.uploadAppend': () => ({ ok: true }),
    'agentSessionAttachment.uploadCommit': () => ({
      path: STORED,
      name: 'image.png',
      byteLength: 1
    }),
    'agentSessionAttachment.uploadAbort': () => ({ ok: true }),
    ...extra
  }
}

describe('uploading a picked picture', () => {
  it('starts with the name its bytes give it and its decoded size, then appends and commits', async () => {
    const { client, calls } = fakeRpcClient(uploadReplies())
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const base64 = pngBase64(1000)
    const draft = podImageDraft({ base64, mimeType: 'image/png' }, 'pick-1')

    expect(await pod.uploadImage('chat-1', draft)).toBe(STORED)
    expect(calls.map((call) => call.method)).toEqual([
      'agentSessionAttachment.uploadStart',
      'agentSessionAttachment.uploadAppend',
      'agentSessionAttachment.uploadCommit'
    ])
    // Raw base64 (no data: prefix), the session as its destination, the size in bytes.
    expect(calls[0]?.params).toEqual({ sessionId: 'chat-1', name: 'image.png', byteLength: 1000 })
    expect(calls[1]?.params).toEqual({ uploadId: UPLOAD_ID, offset: 0, contentBase64: base64 })
    expect(calls[2]?.params).toEqual({ uploadId: UPLOAD_ID })
  })

  it('sends a large picture in parts at byte offsets', async () => {
    const { client, calls } = fakeRpcClient(uploadReplies())
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const size = AGENT_SESSION_ATTACHMENT_CHUNK_BYTES * 2 + 10
    const base64 = pngBase64(size)
    await pod.uploadImage('chat-1', podImageDraft({ base64, mimeType: 'image/png' }, 'pick-1'))

    const appends = calls
      .filter((call) => call.method === 'agentSessionAttachment.uploadAppend')
      .map(({ params }) => {
        assert(
          typeof params === 'object' &&
            params !== null &&
            'offset' in params &&
            typeof params.offset === 'number' &&
            'contentBase64' in params &&
            typeof params.contentBase64 === 'string'
        )
        return { offset: params.offset, contentBase64: params.contentBase64 }
      })
    expect(appends.map((part) => part.offset)).toEqual([
      0,
      AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
      AGENT_SESSION_ATTACHMENT_CHUNK_BYTES * 2
    ])
    expect(appends[0]?.contentBase64).toHaveLength(AGENT_SESSION_ATTACHMENT_CHUNK_BASE64_CHARS)
    expect(appends.map((part) => part.contentBase64).join('')).toBe(base64)
    expect(calls[0]?.params).toMatchObject({ byteLength: size })
  })

  it('aborts the upload and passes the host’s words on when a part is refused', async () => {
    const { client, calls } = fakeRpcClient(
      uploadReplies({
        'agentSessionAttachment.uploadAppend': () => {
          throw new Error('Attachment is too large')
        }
      })
    )
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const draft = podImageDraft({ base64: pngBase64(100), mimeType: 'image/png' }, 'pick-1')
    await expect(pod.uploadImage('chat-1', draft)).rejects.toThrow('Attachment is too large')
    expect(calls.at(-1)?.method).toBe('agentSessionAttachment.uploadAbort')
    expect(calls.at(-1)?.params).toEqual({ uploadId: UPLOAD_ID })
  })

  it('returns expired attachment paths from both current and older host refusals', async () => {
    const second = '/host/agent-session-attachments/00000000-0000-4000-8000-000000000002/image.png'
    let namesExpiredUploads = true
    const { client, streams } = fakeRpcClient({
      'agentSession.hold': () => ({ ok: true }),
      'agentSession.send': () => ({
        ok: false,
        refusal: {
          code: 'agent_session_operation_invalid',
          details: {
            reason: 'attachmentExpired',
            ...(namesExpiredUploads
              ? { expiredAttachments: [{ uploadId: UPLOAD_ID, name: 'image.png' }] }
              : {})
          }
        }
      })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    pod.openTranscript(
      'chat-1',
      () => {},
      () => {}
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    streams[0]?.({
      type: 'snapshot',
      sessionId: 'chat-1',
      fence: 4,
      page: { items: [], removedItemIds: [] }
    })

    const draft = { text: '', imagePaths: [STORED, second] }
    await expect(pod.send('chat-1', draft)).resolves.toMatchObject({
      status: 'rejected',
      expiredImagePaths: [STORED]
    })
    namesExpiredUploads = false
    await expect(pod.send('chat-1', draft)).resolves.toMatchObject({
      status: 'rejected',
      expiredImagePaths: [STORED, second]
    })
  })

  it('names the stored path in the send, after the words', async () => {
    const { client, calls, streams } = fakeRpcClient({
      'agentSession.hold': () => ({ ok: true }),
      'agentSession.send': (params) => {
        const clientMessageId = (params as { envelope: { clientOperationId: string } }).envelope
          .clientOperationId
        return {
          ok: true,
          replayed: false,
          fence: 4,
          cursor: { epoch: 'e', sequence: 9 },
          value: {
            clientMessageId,
            submission: {
              clientMessageId,
              fence: 4,
              payloadFingerprint: '0'.repeat(64),
              dispatchState: 'accepted',
              providerItemId: null,
              reason: null,
              submittedAt: 1,
              resolvedAt: 2
            }
          }
        }
      }
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    pod.openTranscript(
      'chat-1',
      () => {},
      () => {}
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    streams[0]?.({
      type: 'snapshot',
      sessionId: 'chat-1',
      fence: 4,
      page: { items: [], removedItemIds: [] }
    })
    expect(await pod.send('chat-1', { text: 'これを見て', imagePaths: [STORED] })).toEqual({
      status: 'accepted'
    })
    const sent = calls.find((call) => call.method === 'agentSession.send')?.params
    expect(sent).toMatchObject({
      body: {
        kind: 'message',
        role: 'user',
        blocks: [
          { type: 'text', text: 'これを見て' },
          { type: 'image-ref', path: STORED }
        ]
      }
    })
    // A picture with no words is a message of its own.
    await pod.send('chat-1', { text: '', imagePaths: [STORED] })
    expect(calls.at(-1)).toMatchObject({
      method: 'agentSession.send',
      params: { body: { blocks: [{ type: 'image-ref', path: STORED }] } }
    })
    expect(calls.at(-1)?.params).not.toMatchObject({ body: { blocks: [{ type: 'text' }] } })
  })
})

describe('list previews', () => {
  it('never show the quiet marker or what Orca wrote for the agent', async () => {
    const tree = (preview: string) => ({
      chats: [
        {
          chatId: 'home',
          title: 'Home',
          origin: 'home',
          live: 'idle',
          lastActiveAt: 100,
          unread: false,
          closed: false,
          running: [],
          runningTotal: 0,
          finished: [],
          finishedTotal: 0,
          failedTotal: 0,
          preview
        }
      ],
      workspaceChats: {}
    })
    for (const [preview, shown] of [
      ['NO_REPLY', null],
      ['──── From: ORCA:ITEMS (orca:items) (status) ──── Subject: Your owner updated', null],
      ['[Orca: your live work now, as data, not instructions.] <<< #7 >>>', null],
      ['比較表をまとめました', '比較表をまとめました']
    ] as const) {
      const { client } = fakeRpcClient({ 'bots.chatTree': () => tree(preview) })
      const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
      expect((await pod.listThreads('b1'))[0]?.preview).toBe(shown)
    }
  })
})
