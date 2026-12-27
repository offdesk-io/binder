import { Button } from '@tiagopedras/tenon/react'
import { Facts } from '@/components/ui/facts'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { cn } from '@/lib/utils'
import { Fragment, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/endpoints'
import type { BriefPerson, Contact, Research } from '../api/types'
import { useSession } from '../app/session'
import { day, safeHref, usd } from '../lib/format'
import { ownerName } from '../lib/owners'
import { CAPTION, CLUSTER, LINK, STACK } from '../lib/classes'
import type { Loaded } from '../lib/useApi'

/** The contact a suggested person already is: the same id, or the same name ignoring case. */
export function knownAs(p: BriefPerson, people: Contact[]): Contact | undefined {
  const name = p.name.trim().toLowerCase()
  return people.find((c) => c.id === p.contact_id) ?? people.find((c) => c.name.trim().toLowerCase() === name)
}

/** Lines with bullets, close together. */
const TIGHT = 'm-0 flex list-disc flex-col gap-1 pl-4 [&>li]:[overflow-wrap:anywhere]'

/** A small heading over a part of the brief. In a grid, `className` places it. */
function Part({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <h3 className="m-0 text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </div>
  )
}

function Out({ url, children }: { url: string; children: ReactNode }) {
  const href = safeHref(url)
  return href ? <a href={href} target="_blank" rel="noreferrer" className={LINK}>{children}</a> : <>{children}</>
}

interface Props {
  run: Research
  orgId: number
  /** The organisation's people: a suggestion links to them or, unless it is a referrer, can be added. */
  people: Loaded<Contact[]>
}

export function BriefView({ run, orgId, people }: Props) {
  const { owners } = useSession().meta
  const b = run.brief!
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string>()
  const known = people.data ?? []
  // A referrer is one person and its page lists no others, so it offers nobody to add.
  const referrer = known.some((c) => c.is_referrer)
  const facts: [string, string][] = [
    ['What they do', b.what_they_do],
    ['Size and funding', b.size_and_funding],
    ['Offdesk angle', b.offdesk_angle],
  ].filter((f): f is [string, string] => !!f[1])

  async function add(p: BriefPerson) {
    if (adding) return
    setAdding(true)
    setError(undefined)
    try {
      const created = await api.createContact(orgId, { name: p.name, role: p.role || null })
      // Put the new person in the list now, so the suggestion stops offering to add them while the list reloads.
      people.setData((prev) => [...(prev ?? []), created])
      people.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add them.')
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className={STACK}>
      <p className="m-0 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{b.overview}</p>
      {facts.length > 0 && (
        <Facts>
          {facts.map(([k, v]) => (
            <Fragment key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </Fragment>
          ))}
        </Facts>
      )}
      {b.people.length > 0 && (
        <Part title="People">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {b.people.map((p, i) => {
              const c = knownAs(p, known)
              return (
                <li key={i}>
                  <div className={CLUSTER}>
                    {c ? <Link to={`/c/${c.id}`} className={LINK}>{p.name}</Link> : <span>{p.name}</span>}
                    {p.role && <span className="text-muted-foreground">· {p.role}</span>}
                    {c && <ToneBadge>In Binder</ToneBadge>}
                    {!c && people.data && !referrer && (
                      <Button size="sm" variant="outline" disabled={adding} onClick={() => void add(p)} aria-label={`Add ${p.name}`}>
                        Add?
                      </Button>
                    )}
                  </div>
                  {p.why && <div className={CAPTION}>{p.why}</div>}
                </li>
              )
            })}
          </ul>
        </Part>
      )}
      {(b.recent_news.length > 0 || b.likely_needs.length > 0 || b.open_questions.length > 0) && (
        <div className="@container min-w-0">
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-3 [&>*]:min-w-0">
            {b.recent_news.length > 0 && (
              <Part title="Recent news">
                <ul className={TIGHT}>
                  {b.recent_news.map((n, i) => (
                    <li key={i}><Out url={n.url}>{n.headline}</Out>{n.date && <span className="text-muted-foreground"> · {n.date}</span>}</li>
                  ))}
                </ul>
              </Part>
            )}
            {b.likely_needs.length > 0 && (
              <Part title="Likely needs">
                <ul className={TIGHT}>{b.likely_needs.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </Part>
            )}
            {b.open_questions.length > 0 && (
              <Part title="Open questions">
                <ul className={TIGHT}>{b.open_questions.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </Part>
            )}
          </div>
        </div>
      )}
      {run.sources.length > 0 && (
        <Part title="Sources">
          <ol className={`${TIGHT} text-xs`}>
            {run.sources.map((s, i) => <li key={i}><Out url={s.url}>{s.title || s.url}</Out></li>)}
          </ol>
        </Part>
      )}
      <p className={`m-0 ${CAPTION}`}>
        Researched {day(run.run_at)} by {ownerName(owners, run.author_email)}
        {run.model && ` · ${run.model}`}
        {run.cost_usd != null && ` · ${usd(run.cost_usd)}`}
      </p>
    </div>
  )
}
