/* Milliseconds left until `deadlineMs` (epoch ms), ticking once a second; 0 when there is no deadline or it has passed. */
import React from 'react'

export function useCountdown(deadlineMs: number | null): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (deadlineMs === null) return
    const tick = () => {
      const n = Date.now()
      setNow(n)
      if (n >= deadlineMs) clearInterval(id)
    }
    const id = setInterval(tick, 1000)
    const first = setTimeout(tick, 0)          // catch up at once when the deadline just moved
    return () => { clearInterval(id); clearTimeout(first) }
  }, [deadlineMs])
  return deadlineMs === null ? 0 : Math.max(0, deadlineMs - now)
}
