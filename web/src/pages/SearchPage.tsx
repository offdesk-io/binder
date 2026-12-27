import { Link, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Rows } from '@/components/ui/rows'
import { Panel, PanelContent, PanelHeader, PanelTitle } from '@tiagopedras/tenon/react'
import { EmptyNote } from '@/components/ui/empty-note'
import { api } from '../api/endpoints'
import type { SearchHit } from '../api/types'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { Star } from '../components/Star'
import { KindTag } from '../components/KindTag'
import { StatusTag } from '../components/StatusTag'
import { LINK } from '../lib/classes'
import { openInPlace } from '../lib/openInPlace'
import { useApi } from '../lib/useApi'
import { useOrgDrawer } from '../lib/useOrgDrawer'

const GROUPS: { kind: SearchHit['kind']; title: string }[] = [
  { kind: 'org', title: 'Organisations' },
  { kind: 'contact', title: 'Contacts' },
  { kind: 'interaction', title: 'Interactions' },
  { kind: 'research', title: 'Research' },
]

export function hitLink(h: SearchHit): string {
  if (h.kind === 'contact') return `/c/${h.id}`
  if (h.kind === 'interaction') return `/o/${h.org_slug}#i-${h.id}`
  if (h.kind === 'research') return h.contact_id ? `/c/${h.contact_id}#research` : `/o/${h.org_slug}#research`
  return `/o/${h.org_slug}`
}

/** The API wraps each match in \u0002 and \u0003, which never occur in typed text. */
export function Snippet({ text }: { text: string }) {
  return (
    <span className="text-muted-foreground">
      {text.split(/(\u0002[^\u0003]*\u0003)/).map((part, i) =>
        part.startsWith('\u0002') && part.endsWith('\u0003') ? <mark key={i} className="bg-amber-200/70 text-inherit dark:bg-amber-400/30">{part.slice(1, -1)}</mark> : part,
      )}
    </span>
  )
}

export function SearchPage() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  const hits = useApi(() => (q ? api.search(q) : Promise.resolve([] as SearchHit[])), [q], { keep: true })
  const drawer = useOrgDrawer()

  if (!q) return <EmptyNote>Type in the search box to find organisations, people and notes.</EmptyNote>
  if (hits.error) return <Alert variant="destructive"><AlertDescription>{hits.error.message}</AlertDescription></Alert>
  if (!hits.data) return <Loading />
  if (hits.data.length === 0) return <EmptyNote>No matches for “{q}”.</EmptyNote>

  return (
    <div data-sheet="" data-sheet-stack="" className="flex min-w-0 flex-col gap-4 *:min-w-0">
      <h1 className="sr-only">Search</h1>
      {GROUPS.map((g) => {
        const list = hits.data!.filter((h) => h.kind === g.kind)
        if (list.length === 0) return null
        return (
          <Panel key={g.kind}>
            <PanelHeader>
              <PanelTitle>{g.title}</PanelTitle>
            </PanelHeader>
            <PanelContent>
              <Rows>
                {list.map((h) => (
                  <li key={`${h.kind}${h.id}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      {h.kind === 'org' ? (
                        <Link to={hitLink(h)} data-org-open={h.org_slug} className={LINK} onClick={(e) => openInPlace(e, () => drawer.open(h.org_slug))}>{h.title}</Link>
                      ) : (
                        <span className="inline-flex items-baseline gap-1">
                          {h.key_person && <Star />}
                          <Link to={hitLink(h)} className={LINK}>{h.title}</Link>
                        </span>
                      )}
                      {h.kind !== 'org' && <span className="text-muted-foreground">· {h.org_name}</span>}
                      {(h.org_kind === 'partner' || h.org_kind === 'referrer') && <KindTag kind={h.org_kind} />}
                      <StatusTag status={h.org_status} />
                    </div>
                    <div><Snippet text={h.snippet} /></div>
                  </li>
                ))}
              </Rows>
            </PanelContent>
          </Panel>
        )
      })}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={() => hits.reload()} onDeleted={() => hits.reload()} />
    </div>
  )
}
