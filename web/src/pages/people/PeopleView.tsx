import { Alert, AlertDescription } from '@tiagopedras/tenon/react'
import { EmptyNote } from '@/components/ui/empty-note'
import { ItemCard } from '@/components/ui/item-card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Link } from 'react-router-dom'
import { api } from '../../api/endpoints'
import type { KeyPerson, Org } from '../../api/types'
import { KindTag } from '../../components/KindTag'
import { Loading } from '../../components/Loading'
import { Star } from '../../components/Star'
import { LINK } from '../../lib/classes'
import { ago } from '../../lib/format'
import { byOwner, type OwnerValue } from '../../lib/ownerFilter'
import { useApi } from '../../lib/useApi'
import { useIsPhone } from '../../lib/useIsPhone'
import { ReachButtons } from './ReachButtons'

/** True when the person's name, role or organisation contains `needle`, ignoring case. An empty needle matches all. */
export function matchesPerson(p: KeyPerson, needle: string): boolean {
  const n = needle.trim().toLowerCase()
  return !n || [p.name, p.role, p.org_name].some((v) => v?.toLowerCase().includes(n))
}

function Name({ p }: { p: KeyPerson }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <Star />
      <Link to={`/c/${p.id}`} className={LINK}>{p.name}</Link>
    </span>
  )
}

/** Where they are: their organisation, or for a referrer's own person a Referrer pill, since the record is them. */
function Where({ p }: { p: KeyPerson }) {
  return p.referrer ? <KindTag kind="referrer" /> : <Link to={`/o/${p.org_slug}`} className={LINK}>{p.org_name}</Link>
}

/** The people whose organisation has the owner `value` stands for. A person has no owner of their own. */
export function peopleByOwner(people: KeyPerson[], orgs: Org[], value: OwnerValue): KeyPerson[] {
  if (!value) return people
  const ownerOf = new Map(orgs.map((o) => [o.id, o.owner_email]))
  return byOwner(people.map((p) => ({ p, owner_email: ownerOf.get(p.org_id) ?? null })), value).map((x) => x.p)
}

const HEADS = ['Name', 'Role', 'Organisation', 'Last contact', 'Introduced', 'Reach']

/** The People view of the pipeline: every key person, A to Z, with one tap to reach them. `find` is the page's
 * filter box, `owner` its Handled by choice, read against `orgs` (undefined while they load, or failed with `orgsError`). */
export function PeopleView({ find, owner = '', orgs, orgsError }: { find: string; owner?: OwnerValue; orgs?: Org[]; orgsError?: Error }) {
  const phone = useIsPhone()
  const people = useApi(() => api.people(), [])

  if (people.error) return <Alert variant="destructive"><AlertDescription>{people.error.message}</AlertDescription></Alert>
  // A person is read against their organisation's owner, so with an owner chosen the organisations are waited for.
  if (owner && orgsError) return <Alert variant="destructive"><AlertDescription>{orgsError.message}</AlertDescription></Alert>
  if (!people.data || (owner && !orgs)) return <Loading />
  const rows = peopleByOwner(people.data, orgs ?? [], owner).filter((p) => matchesPerson(p, find))
  if (rows.length === 0) {
    return (
      <EmptyNote>
        {find.trim() || owner ? 'Nobody matches this filter.' : 'No key people yet. Star someone as a key connector on their page, or add a referrer.'}
      </EmptyNote>
    )
  }
  if (phone) {
    return (
      <div data-sheet="" data-sheet-stack="" className="flex flex-col gap-3">
        {rows.map((p) => (
          <ItemCard
            key={p.id}
            titleAs="h2"
            title={<Name p={p} />}
            summary={<span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">{p.role && <span>{p.role}</span>}<Where p={p} /></span>}
            meta={
              <span>
                {[`Last contact ${ago(p.last_contact)}`, p.introduced_count > 0 && `Introduced ${p.introduced_count}`]
                  .filter(Boolean).join(' · ')}
              </span>
            }
            footer={<ReachButtons c={p} />}
          />
        ))}
      </div>
    )
  }
  return (
    <Table aria-label="Key people">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {HEADS.map((h) => (
            <TableHead key={h} scope="col" data-numeric={h === 'Introduced' ? true : undefined} className={h === 'Introduced' ? 'text-right' : undefined}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((p) => (
          <TableRow key={p.id}>
            <TableCell className="whitespace-normal"><Name p={p} /></TableCell>
            <TableCell>{p.role}</TableCell>
            <TableCell><Where p={p} /></TableCell>
            <TableCell className="text-muted-foreground">{ago(p.last_contact)}</TableCell>
            <TableCell data-numeric className="text-right tabular-nums">{p.introduced_count > 0 ? p.introduced_count : ''}</TableCell>
            <TableCell><ReachButtons c={p} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
