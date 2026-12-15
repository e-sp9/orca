// The open chat's search, as state: the words looked for, the rows holding them and which one is
// shown. The hits are worked out on the phone from the rows on screen (core/pod-chat-search); a
// new hit or a press on an arrow asks the pane to bring that row under the header.
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PodMessage } from '../core/pod-chat-model'
import {
  podChatSearchHits,
  podSearchCount,
  podSearchIndex,
  podSearchStep
} from '../core/pod-chat-search'

export function usePodChatSearch(
  messages: readonly PodMessage[],
  /** Scrolls the row into view. */
  jumpTo: (id: string | null) => void
) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState<{
    query: string
    messages: readonly PodMessage[]
    hits: string[]
  } | null>(null)
  const query = search?.query ?? ''
  // The hit the reader is on, kept while it still matches; a new query starts at the newest hit.
  const [wanted, setWanted] = useState<string | null>(null)
  const [jumps, setJumps] = useState(0)
  const hits = useMemo(
    () => (search?.messages === messages ? search.hits : podChatSearchHits(messages, query)),
    [search, messages, query]
  )
  const index = podSearchIndex(hits, wanted)
  const currentId = index >= 0 ? (hits[index] ?? null) : null

  const jump = useRef(jumpTo)
  useLayoutEffect(() => {
    jump.current = jumpTo
  }, [jumpTo])
  useLayoutEffect(() => {
    jump.current(currentId)
  }, [currentId, jumps])

  const change = useCallback(
    (next: string) => {
      // Pinned at once, so rows arriving while the search is open never move the reader.
      const hits = podChatSearchHits(messages, next)
      setSearch({ query: next, messages, hits })
      setWanted(hits[hits.length - 1] ?? null)
    },
    [messages]
  )
  const step = useCallback(
    (by: 1 | -1) => {
      const next = podSearchStep(hits.length, index, by)
      if (next >= 0) {
        setWanted(hits[next] ?? null)
        // One hit only: the press still brings it back into view.
        setJumps((count) => count + 1)
      }
    },
    [hits, index]
  )
  const close = useCallback(() => {
    setOpen(false)
    setSearch(null)
    setWanted(null)
  }, [])

  return {
    open,
    query,
    currentId,
    jumps,
    count: podSearchCount(index, hits.length),
    canStep: hits.length > 0,
    openSearch: useCallback(() => setOpen(true), []),
    close,
    change,
    step
  }
}
