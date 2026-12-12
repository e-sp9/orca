import { useCallback, useState } from 'react'
import type { PodListSection } from '../core/pod-group-view'

type TalkSectionOrder = {
  context: string
  sections: readonly PodListSection[]
}

export function usePodTalkSectionOrder(input: TalkSectionOrder) {
  const [frozen, setFrozen] = useState<{ context: string; ranks: Map<string, number> } | null>(null)
  // Keep the measured positions while still rendering the latest Bot data.
  const sections =
    frozen?.context === input.context
      ? input.sections.map((section) => ({
          ...section,
          bots: [...section.bots].sort(
            (a, b) => (frozen.ranks.get(a.id) ?? 0) - (frozen.ranks.get(b.id) ?? 0)
          )
        }))
      : input.sections
  const context = JSON.stringify([
    input.context,
    sections.map((section) => section.bots.map((bot) => bot.id))
  ])
  const lock = (current: TalkSectionOrder) => {
    setFrozen((previous) => {
      if (previous) {
        return previous
      }
      const ids = current.sections.flatMap((section) => section.bots.map((bot) => bot.id))
      return { context: current.context, ranks: new Map(ids.map((id, index) => [id, index])) }
    })
  }
  const unlock = useCallback(() => setFrozen(null), [])
  return { locked: frozen !== null, context, sections, lock, unlock }
}
