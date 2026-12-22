import { useEffect, useRef, useState } from 'react'
import { RiSearchLine } from '@remixicon/react'
import { Input } from '@/components/ui/input'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

/** The global search. `/` anywhere outside a field focuses it; typing opens
 * /search?q=… after a short pause; Escape leaves it. */
export function SearchBox() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const onSearch = pathname === '/search'
  const urlQ = onSearch ? params.get('q') ?? '' : ''
  const [text, setText] = useState(urlQ)
  // The address as it is when the pause ends, so a change made meanwhile (the drawer's ?org=) is not undone.
  const current = useRef(params)
  current.current = params
  const input = useRef<HTMLInputElement>(null)
  // The last query this box put in the URL or took from it, so the URL and the
  // text can tell their own changes from the other side's.
  const lastQ = useRef(urlQ)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.isComposing || e.defaultPrevented) return
      if (e.target instanceof Element) {
        if (e.target.closest('input, textarea, select')) return
        if ((e.target as HTMLElement).isContentEditable) return
      }
      if (document.querySelector('[data-slot="dialog-content"]')) return
      if (document.querySelector('[data-slot="sheet-content"]')) return
      e.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Back and forward change the URL under the box; follow it, but leave
  // alone text that is only waiting to be sent.
  useEffect(() => {
    if (urlQ === lastQ.current) return
    lastQ.current = urlQ
    setText(urlQ)
  }, [urlQ])

  // Any other page starts with an empty box, so unsent text cannot follow the
  // visitor there.
  useEffect(() => {
    if (onSearch) return
    lastQ.current = ''
    setText('')
  }, [pathname])

  useEffect(() => {
    const q = text.trim()
    if (q === lastQ.current || (!onSearch && !q)) return
    const t = setTimeout(() => {
      lastQ.current = q
      if (onSearch) {
        const next = new URLSearchParams(current.current)
        if (q) next.set('q', q)
        else next.delete('q')
        const search = next.toString()
        navigate({ pathname: '/search', search: search ? `?${search}` : '' }, { replace: true })
      } else {
        navigate(`/search?q=${encodeURIComponent(q)}`)
      }
    }, 200)
    return () => clearTimeout(t)
  }, [text, pathname])

  return (
    <div className="relative min-w-0">
      <RiSearchLine aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        className="pl-8"
        type="search"
        aria-label="Search"
        placeholder="Search   /"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') input.current?.blur()
        }}
      />
    </div>
  )
}
