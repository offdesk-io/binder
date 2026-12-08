import { Alert, ColumnEmpty, Dropdown, Input, type DropdownOption } from '@tiagopedras/tenon'
import { Link } from 'react-router-dom'
import { api, type OrgSort } from '../api/endpoints'
import type { Org } from '../api/types'
import { useNewOrg } from '../app/newOrg'
import { useSession } from '../app/session'
import { Loading } from '../components/Loading'
import { NextStep, OrgCard } from '../components/OrgCard'
import { OrgDrawer } from '../components/OrgDrawer'
import { SectorLabel } from '../components/SectorLabel'
import { StatusTag } from '../components/StatusTag'
import { ago, label, money } from '../lib/format'
import { matchesText } from '../lib/matchesText'
import { openInPlace } from '../lib/openInPlace'
import { ownerName } from '../lib/owners'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { useApi } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { useUrlState, useUrlText } from '../lib/useUrlState'

export interface ListFilters {
  status: string
  owner: string
  tag: string
}

export function filterOrgs(orgs: Org[], f: ListFilters): Org[] {
  return byOwner(orgs, f.owner).filter(
    (o) => (!f.status || o.status === f.status) && (!f.tag || o.tags.includes(f.tag)),
  )
}

export function options(values: (string | null)[], any: string): DropdownOption[] {
  const unique = Array.from(new Set(values.filter((v): v is string => !!v))).sort()
  return [{ value: '', label: any }, ...unique.map((v) => ({ value: v, label: v }))]
}

const SORTS: DropdownOption<OrgSort>[] = [
  { value: 'name', label: 'Name' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'last_contact', label: 'Last contact' },
  { value: 'value', label: 'Value' },
]

export function ClientsPage() {
  const { meta, me } = useSession()
  const phone = useIsPhone()
  const [find, setFind] = useUrlText()
  const statuses = meta.client_statuses
  const [owner, setOwner] = useOwnerFilter()
  const [status, setStatus] = useUrlState<string>('status', '', { values: ['', ...statuses] })
  const [tag, setTag] = useUrlState<string>('tag', '')
  const [sort, setSort] = useUrlState<OrgSort>('sort', 'name', { values: SORTS.map((s) => s.value) })
  const f: ListFilters = { status, owner, tag }
  const orgs = useApi(() => api.orgs({ kind: 'client', sort }), [sort], { keep: true })

  const drawer = useOrgDrawer()
  /** A record saved in the drawer replaces its row in place, without asking the API for the list again. An edited row
   * keeps its position until the next load, even if the sort or filters would now put it elsewhere. Before the list
   * has loaded there is no row to replace, and the load in flight will bring the saved record. */
  function changed(saved: Org) {
    if (!orgs.data) return
    orgs.setData((prev) => (prev ?? []).flatMap((o) => (o.id !== saved.id ? [o] : saved.kind === 'client' ? [saved] : [])))
  }

  /** A new organisation gets its row, whatever would hide it is cleared, and it opens in the drawer. The row is added
   * at once so focus has somewhere to return, and the list is asked for again so the server's order puts it in place. */
  function created(o: Org) {
    const mine = o.kind === 'client'
    if (mine && orgs.data) orgs.setData((prev) => [o, ...(prev ?? []).filter((x) => x.id !== o.id)])
    if (mine) orgs.reload()
    drawer.open(o.slug, [...(find ? ['q'] : []), ...(mine && filterOrgs([o], f).length === 0 ? ['status', 'owner', 'tag'] : [])])
  }
  useNewOrg(created)

  const all = orgs.data ?? []
  const rows = filterOrgs(all, f).filter((o) => matchesText(o, find))
  
  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Clients</h1>
      {orgs.data && (
        <div className="tn-custom-filterbar">
          <div className="tn-custom-filterbar-end">
            <Input type="search" className="tn-custom-find" aria-label="Filter organisations" placeholder="Filter organisations…"
              value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
        </div>
      )}
      <div className="tn-toolbar">
        <div className="tn-cluster">
          <Dropdown className="tn-custom-filter" aria-label="Handled by" value={f.owner} onChange={setOwner}
            options={ownerOptions(all, me.email, f.owner, meta.owners)} />
          <Dropdown className="tn-custom-filter" aria-label="Status" value={f.status} onChange={setStatus}
            options={[{ value: '', label: 'Any status' }, ...statuses.map((s) => ({ value: s, label: label(s) }))]} />
          <Dropdown className="tn-custom-filter" aria-label="Tag" value={f.tag} onChange={setTag}
            options={options(all.flatMap((o) => o.tags), 'Any tag')} />
          <Dropdown className="tn-custom-filter" aria-label="Sort" value={sort} onChange={setSort} options={SORTS} />
        </div>
      </div>
      {orgs.error ? (
        <Alert tone="error">{orgs.error.message}</Alert>
      ) : !orgs.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <ColumnEmpty>Nothing matches these filters.</ColumnEmpty>
      ) : phone ? (
        <div className="tn-stack">{rows.map((o) => <OrgCard key={o.id} org={o} onOpen={(x) => drawer.open(x.slug)} />)}</div>
      ) : (
        <div className="tn-table-wrap">
          <table className="tn-custom-table">
            <caption>{rows.length === 1 ? '1 client' : `${rows.length} clients`}</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Sector</th>
                <th scope="col">Status</th>
                <th scope="col">Handled by</th>
                <th scope="col">Last contact</th>
                <th scope="col">Next step</th>
                <th scope="col" data-numeric>Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to={`/o/${o.slug}`} data-org-open={o.slug} onClick={(e) => openInPlace(e, () => drawer.open(o.slug))}>{o.name}</Link>
                  </td>
                  <td>
                    <SectorLabel sector={o.sector} />
                  </td>
                  <td><StatusTag status={o.status} /></td>
                  <td>{ownerName(meta.owners, o.owner_email)}</td>
                  <td>{ago(o.last_contact)}</td>
                  <td><NextStep org={o} /></td>
                  <td data-numeric className="tn-numeric">{money(o.value_estimate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={changed} onDeleted={() => orgs.reload()} />
    </div>
  )
}
