import { Dropdown, type DropdownOption } from '@/components/ui/dropdown'
import { Alert, AlertDescription } from '@tiagopedras/tenon/react'
import { EmptyNote } from '@/components/ui/empty-note'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Link } from 'react-router-dom'
import { api, type OrgSort } from '../api/endpoints'
import type { Org } from '../api/types'
import { useNewOrg } from '../app/newOrg'
import { useSession } from '../app/session'
import { FilterBar } from '../components/FilterBar'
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
import { LINK } from '../lib/classes'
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
  const add = useNewOrg(created)

  const all = orgs.data ?? []
  const rows = filterOrgs(all, f).filter((o) => matchesText(o, find))

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Clients</h1>
      <FilterBar
        left={<>
          <Dropdown className="w-auto min-w-[9rem] max-md:min-w-0 max-md:flex-[1.5]" aria-label="Status" value={f.status} onChange={setStatus}
            options={[{ value: '', label: 'Any status' }, ...statuses.map((s) => ({ value: s, label: label(s) }))]} />
          <Dropdown className="w-auto min-w-[9rem] max-md:min-w-0 max-md:flex-1" aria-label="Tag" value={f.tag} onChange={setTag}
            options={options(all.flatMap((o) => o.tags), 'Any tag')} />
          <Dropdown className="w-auto min-w-[9rem] max-md:min-w-0 max-md:flex-1" aria-label="Sort" value={sort} onChange={setSort} options={SORTS} />
        </>}
        find={find} onFind={setFind} noun="organisations"
        owner={{ value: f.owner, onChange: setOwner, options: ownerOptions(all, me.email, f.owner, meta.owners) }}
        onAdd={() => add({ kind: 'client' })} />
      {orgs.error ? (
        <Alert variant="destructive"><AlertDescription>{orgs.error.message}</AlertDescription></Alert>
      ) : !orgs.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyNote>Nothing matches these filters.</EmptyNote>
      ) : phone ? (
        <div data-sheet="" data-sheet-stack="" className="flex flex-col gap-3">{rows.map((o) => <OrgCard key={o.id} org={o} onOpen={(x) => drawer.open(x.slug)} />)}</div>
      ) : (
        <Table>
          <TableCaption className="sr-only">{rows.length === 1 ? '1 client' : `${rows.length} clients`}</TableCaption>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Sector</TableHead>
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col">Handled by</TableHead>
              <TableHead scope="col">Last contact</TableHead>
              <TableHead scope="col">Next step</TableHead>
              <TableHead scope="col" data-numeric className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="whitespace-normal">
                  <Link to={`/o/${o.slug}`} data-org-open={o.slug} className={LINK} onClick={(e) => openInPlace(e, () => drawer.open(o.slug))}>{o.name}</Link>
                </TableCell>
                <TableCell><SectorLabel sector={o.sector} /></TableCell>
                <TableCell><StatusTag status={o.status} /></TableCell>
                <TableCell>{ownerName(meta.owners, o.owner_email)}</TableCell>
                <TableCell className="text-muted-foreground">{ago(o.last_contact)}</TableCell>
                <TableCell className="whitespace-normal"><NextStep org={o} /></TableCell>
                <TableCell data-numeric className="text-right tabular-nums">{money(o.value_estimate)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={changed} onDeleted={() => orgs.reload()} />
    </div>
  )
}
