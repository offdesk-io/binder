import { Alert, AlertDescription } from '@tiagopedras/tenon/react'
import { EmptyNote } from '@/components/ui/empty-note'
import { useEffect, useState } from 'react'
import { api } from '../api/endpoints'
import type { Org } from '../api/types'
import { useNewOrg } from '../app/newOrg'
import { useSession } from '../app/session'
import { FilterBar } from '../components/FilterBar'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { ViewSwitch } from '../components/ViewSwitch'
import { matchesText } from '../lib/matchesText'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { putOrg, stages, wonStage, type Spot, type Stage } from '../lib/pipeline'
import { useApi } from '../lib/useApi'
import { useBoardMoves } from '../lib/useBoardMoves'
import { useIsPhone } from '../lib/useIsPhone'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { usePathChoice, useUrlText } from '../lib/useUrlState'
import { LEADS_VIEW, type View } from '../lib/views'
import { PipelineColumns } from './pipeline/PipelineColumns'
import { StageGroup } from './pipeline/StageGroup'
import { COMPANY_HEADS, StageTable } from './pipeline/TableHead'

/** The leads in the board's order, with every client ever won, which has no time limit. */
function load(): Promise<Org[]> {
  return Promise.all([api.orgs({ kind: 'lead', sort: 'board' }), api.orgs({ kind: 'client', won: true })]).then(([leads, won]) => [...leads, ...won])
}

/** A saved record replaces its old copy; one that no longer belongs among the leads leaves. A client belongs only for
 * having been won, and the won clients stay newest-won first. */
function place(prev: Org[] | undefined, org: Org): Org[] {
  const belongs = org.kind === 'lead' || (org.kind === 'client' && !!org.won_at)
  const out = belongs ? putOrg(prev, org) : (prev ?? []).filter((o) => o.id !== org.id)
  const byWon = (a: Org, b: Org) => (a.won_at ?? '') < (b.won_at ?? '') ? 1 : (a.won_at ?? '') > (b.won_at ?? '') ? -1 : 0
  return [...out.filter((o) => o.kind !== 'client'), ...out.filter((o) => o.kind === 'client').sort(byWon)]
}

export function PipelinePage() {
  const { meta, me } = useSession()
  const phone = useIsPhone()
  const orgs = useApi(() => load(), [])
  const [notice, setNotice] = useState<string>()
  const [owner, setOwner] = useOwnerFilter()
  const [find, setFind] = useUrlText()
  const [view, setView] = usePathChoice(LEADS_VIEW)
  const moves = useBoardMoves(orgs, place)
  const drawer = useOrgDrawer()

  function chooseView(v: View) {
    setView(v)
    moves.clearError()
  }

  // A failed move's message belongs to the board behind; opening a record moves on from it.
  useEffect(() => { if (drawer.slug) moves.clearError() }, [drawer.slug])

  /** A card put down on the board. Dropped on Won, a lead is shown as the client it becomes. */
  function moveTo(org: Org, status: string, spot: Spot) {
    if (org.kind === 'client') return
    setNotice(undefined)
    moves.move(org, status, spot, status === 'won'
      ? { ...org, kind: 'client', status: meta.client_statuses[0] ?? 'active', won_at: new Date().toISOString() }
      : undefined)
  }

  /** A record saved in the drawer goes to its stage. A lead that has just become a client moves to Won, or leaves with
   * a notice if it was not won; later saves of that client (or of one opened by its link) say nothing. */
  function changed(saved: Org) {
    setNotice(undefined)
    const was = orgs.data?.find((o) => o.id === saved.id)
    orgs.setData((prev) => place(prev, saved))
    if (saved.kind === 'client' && was?.kind === 'lead') setNotice(`${saved.name} is now a client.`)
  }

  /** A new organisation goes under its stage and opens in the drawer, with the filters cleared enough to show its row. */
  function created(o: Org) {
    orgs.setData((prev) => place(prev, o))
    drawer.open(o.slug, [...(find ? ['q'] : []), ...(byOwner([o], owner).length === 0 ? ['owner'] : [])])
  }

  const addOrganisation = useNewOrg(created)
  const drawerEl = <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={changed} onDeleted={() => orgs.reload()} />

  if (orgs.error) return <Alert variant="destructive"><AlertDescription>{orgs.error.message}</AlertDescription></Alert>
  if (!orgs.data) return <Loading />
  const shown = byOwner(orgs.data, owner).filter((o) => matchesText(o, find))
  // The lead statuses, Won left out (a won lead is a client), then Won at the end from the won clients. A status not in
  // the list isn't shown.
  const groups: Stage[] = [
    ...stages(shown.filter((o) => o.kind === 'lead'), meta.lead_statuses.filter((s) => s !== 'won'), view),
    wonStage(shown.filter((o) => o.kind === 'client')),
  ]
  const columns = phone ? 1 : COMPANY_HEADS.length
  const filtering = owner !== '' || find.trim() !== ''

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">Pipeline</h1>
      <FilterBar
        left={<ViewSwitch value={view} onChange={chooseView} />}
        find={find} onFind={setFind} noun="organisations"
        owner={{ value: owner, onChange: setOwner, options: ownerOptions(orgs.data, me.email, owner, meta.owners) }}
        onAdd={() => addOrganisation()} />
      {notice && <Alert variant="success"><AlertDescription>{notice}</AlertDescription></Alert>}
      {moves.error && <Alert variant="destructive"><AlertDescription>{moves.error}</AlertDescription></Alert>}
      {groups.every((g) => g.orgs.length === 0) ? (
        <EmptyNote>{filtering ? 'Nothing matches these filters.' : 'No leads yet.'}</EmptyNote>
      ) : view === 'board' ? (
        <PipelineColumns stages={groups} noun="leads" title="Leads by stage" locked="won"
          onOpen={(o) => drawer.open(o.slug)} onMove={moveTo}
          onAdd={(status) => addOrganisation({ kind: 'lead', status })} />
      ) : (
        <StageTable label="Leads by stage" heads={phone ? undefined : COMPANY_HEADS}>
          {groups.map((g) => (
            <StageGroup key={g.status} stage={g} phone={phone} columns={columns} forceOpen={!!find.trim()}
              onOpen={(o) => drawer.open(o.slug)} />
          ))}
        </StageTable>
      )}
      {drawerEl}
    </div>
  )
}
