import { useEffect, useState } from 'react'

/** The time, refreshed once a minute: what the lists' relative times are worked out from. */
export function usePodNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(tick)
  }, [])
  return now
}
