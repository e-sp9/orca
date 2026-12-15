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
