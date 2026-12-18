import { expect, it } from 'vitest'
import { demoCardsBot } from '../adapters/mock-pod-chat-demo-cards'
import { demoElsewhereItems } from '../adapters/mock-pod-chat-demo-extras'
import { podPromptPreview } from './pod-prompt-preview'

it('uses one line from the first unanswered question, item title or approval', () => {
  const messages = demoCardsBot(1000000).chats[0].messages
  const ask = messages.find((m) => m.kind === 'ask' && m.id === 'e11')
  const approval = messages.find((m) => m.kind === 'approval' && m.id === 'e10')
  if (ask?.kind !== 'ask' || approval?.kind !== 'approval') {
    throw new Error('Missing demo prompts')
  }
  expect(
    podPromptPreview({
      ...ask,
      answered: { dinner: ['japanese'] },
      questions: [ask.questions[0], { ...ask.questions[1], question: 'When?\nTonight?' }]
    })
  ).toBe('When?')
  expect(podPromptPreview({ ...approval, title: 'Plan\nDetail' })).toBe('Plan')
  const items = demoElsewhereItems(1000000)
  expect(podPromptPreview(items[0])).toBe('どの会社で進めますか？')
  expect(podPromptPreview(items[3])).toBe('#23 担当者の確認')
})

it('uses the first visible line of the unanswered question without Markdown formatting', () => {
  const ask = demoCardsBot(1000000).chats[0].messages.find((m) => m.kind === 'ask')
  if (!ask) {
    throw new Error('Missing demo question')
  }
  expect(
    podPromptPreview({
      ...ask,
      questions: [
        {
          ...ask.questions[0],
          question:
            '---\n\n次に**どの確認**から？ *先に* `check` と [手順](item:9) を確認 \\*\n補足'
        }
      ]
    })
  ).toBe('次にどの確認から？ 先に check と 手順 を確認 *')
})

it('prefers the plain-text approval title over the description', () => {
  const approval = demoCardsBot(1000000).chats[0].messages.find((m) => m.kind === 'approval')
  if (!approval) {
    throw new Error('Missing demo approval')
  }
  expect(
    podPromptPreview({ ...approval, title: '**Plan**\nDetail', description: 'Review the plan' })
  ).toBe('Plan')
})

it.each(['', '---', '**', ' \t\n '])(
  'uses the plain-text description when the approval title %j has no visible text',
  (title) => {
    const approval = demoCardsBot(1000000).chats[0].messages.find((m) => m.kind === 'approval')
    if (!approval) {
      throw new Error('Missing demo approval')
    }
    expect(podPromptPreview({ ...approval, title, description: '[Review the plan](item:9)' })).toBe(
      'Review the plan'
    )
  }
)

it('keeps the preview empty when neither the approval title nor description has visible text', () => {
  const approval = demoCardsBot(1000000).chats[0].messages.find((m) => m.kind === 'approval')
  if (!approval) {
    throw new Error('Missing demo approval')
  }
  expect(podPromptPreview({ ...approval, title: '---', description: '**' })).toBe('')
})

it('keeps literal asterisks in the item title used when there is no open question', () => {
  const item = demoElsewhereItems(1000000)[3]
  expect(podPromptPreview({ ...item, itemTitle: '確認 *優先*\n補足' })).toBe('#23 確認 *優先*')
})
