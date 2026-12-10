import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { writeChoice } from './remembered'

/** A remembered choice, with the values an older version kept mapped to today's (a board view once kept as 'columns'). */
export function readRemembered<T extends string>(key: string, values: readonly T[] | undefined, fallback: T, was: Record<string, T> = {}): T {
  try {
    const stored = localStorage.getItem(key)
    // Without a fixed list of values the choice is dynamic, such as an owner's email, and any kept text stands.
    if (!values) return stored === null ? fallback : (stored as T)
    const kept = stored ?? ''
    return values.find((v) => v === kept) ?? was[kept] ?? fallback
  } catch {
    return fallback
  }
}

export interface UrlStateOptions<T extends string> {
  /** The values the param may take; anything else reads as the remembered choice, or the fallback. */
  values?: readonly T[]
  /** A change is a new history entry, as a change of view is. Otherwise it replaces the entry, as a filter does. */
  push?: boolean
  /** Where the choice is kept per device. A missing param takes the remembered choice and writes it into the address in
   * place; a param in the address wins and becomes the remembered choice. Without `values` any text can be kept, and
   * the fallback is left out of the address as it is without `remember`, and the remembered choice is taken only when
   * the page opens: a param removed after that reads as the fallback and becomes the remembered choice. */
  remember?: string
  /** Values an older version kept under `remember`, mapped to today's. */
  was?: Record<string, T>
}

/** One setting of the page's view, kept in the address as ?<key>=<value>, so Back and Forward step through it and a
 * copied link opens the same view. Without `remember`, the fallback is left out of the address. */
export function useUrlState<T extends string>(key: string, fallback: T, opts: UrlStateOptions<T> = {}): [T, (v: T) => void] {
  const { values, push = false, remember, was } = opts
  const [params, setParams] = useSearchParams()
  const raw = params.get(key)
  const valid = raw !== null && (!values || values.includes(raw as T))
  const opening = useRef(true)
  const dynamic = !!remember && !values
  const value: T = valid ? (raw as T) : remember && (!dynamic || opening.current) ? readRemembered(remember, values, fallback, was) : fallback

  useEffect(() => {
    opening.current = false
    if (!remember) return
    if (valid) {
      writeChoice(remember, value)
      return
    }
    // A dynamic choice that is the fallback has nothing to show in the address, and is the one to remember.
    if (dynamic && value === fallback) {
      writeChoice(remember, value)
      return
    }
    const p = new URLSearchParams(params)
    p.set(key, value)
    setParams(p, { replace: true })
  }, [remember, valid, value])

  const set = (v: T) => {
    if (remember) writeChoice(remember, v)
    const p = new URLSearchParams(params)
    if (v === fallback && (!remember || !values)) p.delete(key)
    else p.set(key, v)
    // The same choice again changes nothing, and adds no entry.
    if (p.toString() === params.toString()) return
    setParams(p, { replace: !push })
  }
  return [value, set]
}

/** A filter box's text, kept in the address as ?<key>= (q by default). Typing replaces the entry. The box keeps its own
 * text so a keystroke is never lost to the router catching up, and follows the address when Back, Forward or the page
 * changes it. */
export function useUrlText(key = 'q'): [string, (v: string) => void] {
  const [params, setParams] = useSearchParams()
  const inUrl = params.get(key) ?? ''
  const [text, setText] = useState(inUrl)
  // What this box has written and the address has not yet shown, oldest first.
  const written = useRef<string[]>([])

  useEffect(() => {
    const at = written.current.indexOf(inUrl)
    if (at >= 0) {
      written.current = written.current.slice(at + 1)
      return
    }
    written.current = []
    setText(inUrl)
  }, [inUrl])

  const set = (v: string) => {
    setText(v)
    written.current.push(v)
    const p = new URLSearchParams(params)
    if (v) p.set(key, v)
    else p.delete(key)
    setParams(p, { replace: true })
  }
  return [text, set]
}

/** A page whose view is the last part of its path, such as /leads/board. */
export interface PathChoice<T extends string> {
  base: string
  values: readonly T[]
  fallback: T
  /** Where the choice is kept per device. */
  remember: string
  /** Values an older version kept, mapped to today's. */
  was?: Record<string, T>
}

/** The view a path names, or undefined when it names none of the choice's. */
export function viewInPath<T extends string>(c: PathChoice<T>, pathname: string): T | undefined {
  if (!pathname.startsWith(`${c.base}/`)) return undefined
  const rest = pathname.slice(c.base.length + 1)
  return c.values.find((v) => v === rest)
}

export const rememberedView = <T extends string>(c: PathChoice<T>): T => readRemembered(c.remember, c.values, c.fallback, c.was)

/** The page's view from its path, and a change of it, which pushes an entry and keeps the query. A path with no view
 * reads as the remembered one (`ViewRoute` writes it in). A view that arrives by link becomes the remembered one.
 * `replace` swaps the view in the same entry, keeping its state, for a change the page makes on its own. */
export function usePathChoice<T extends string>(c: PathChoice<T>): [T, (v: T, opts?: { replace?: boolean }) => void] {
  const location = useLocation()
  const navigate = useNavigate()
  const inPath = viewInPath(c, location.pathname)
  const value = inPath ?? rememberedView(c)

  useEffect(() => { if (inPath) writeChoice(c.remember, inPath) }, [c.remember, inPath])

  const set = useCallback((v: T, opts: { replace?: boolean } = {}) => {
    if (v === inPath) return
    writeChoice(c.remember, v)
    navigate({ pathname: `${c.base}/${v}`, search: location.search },
      opts.replace ? { replace: true, state: location.state } : undefined)
  }, [c.base, c.remember, inPath, location.search, location.state, navigate])
  return [value, set]
}
