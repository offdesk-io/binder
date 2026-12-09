import { useEffect, useState } from 'react'

/** A large laptop and up, where the calendar fills the window. */
const QUERY = '(min-width: 1200px)'

export function useIsWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(QUERY).matches)
  useEffect(() => {
    const m = window.matchMedia(QUERY)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    on()
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}
