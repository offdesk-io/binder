import { SegmentedControl } from '@/components/ui/segmented-control'
import { Dropdown } from '@/components/ui/dropdown'
import { useState } from 'react'
import type { Org } from '../api/types'
import { useNewOrg } from '../app/newOrg'
import { FilterBar } from '../components/FilterBar'
import { OrgDrawer } from '../components/OrgDrawer'
import { api } from '../api/endpoints'
import { useSession } from '../app/session'
import { ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { useApi } from '../lib/useApi'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { usePathChoice, useUrlState, useUrlText } from '../lib/useUrlState'
import { PEOPLE_VIEW } from '../lib/views'
import { PeopleView } from './people/PeopleView'
import { ThanksView, years } from './people/ThanksView'

/** The view switch reads People (the key people, /people/people) and Thanks (the year-end checklist, /people/thanks).
 * The filter text is ?q= and a year other than this one is ?year=. */
export function PeoplePage() {
  const [peopleMode, choosePeopleMode] = usePathChoice(PEOPLE_VIEW)
  const [findPeople, setFindPeople] = useUrlText()
  const { meta, me } = useSession()
  const [owner, setOwner] = useOwnerFilter()
  // A person has no owner, their organisation does, so the organisations load alongside.
  const orgs = useApi(() => api.orgs(), [])
  const yearOptions = years().map(String)
  const [yearText, setYear] = useUrlState<string>('year', yearOptions[0], { values: yearOptions })
  const year = Number(yearText)
  const drawer = useOrgDrawer()
  // A new person is a referrer, the record a key person can be on their own. It opens in the drawer, and the views
  // load again to list them.
  const [loads, setLoads] = useState(0)
  function created(o: Org) {
    setLoads((n) => n + 1)
    drawer.open(o.slug, findPeople ? ['q'] : [])
  }
  const add = useNewOrg(created)
  const thanks = peopleMode === 'thanks'
  // The Thanks view has nothing to filter by text or owner.

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Key people</h1>
      <FilterBar
        left={<>
          <SegmentedControl aria-label="View" value={peopleMode} onChange={(m) => choosePeopleMode(m)}
            options={[{ value: 'people', label: 'People' }, { value: 'thanks', label: 'Thanks' }]} />
          {thanks && (
            <Dropdown className="w-auto min-w-[9rem]" aria-label="Year" value={yearText} onChange={setYear}
              options={yearOptions.map((y) => ({ value: y, label: y }))} />
          )}
        </>}
        find={thanks ? '' : findPeople} onFind={setFindPeople} noun="people" findDisabled={thanks}
        owner={{ value: owner, onChange: setOwner, options: ownerOptions(orgs.data ?? [], me.email, owner, meta.owners), disabled: thanks }}
        onAdd={() => add({ kind: 'referrer' })} />
      {thanks ? <ThanksView key={loads} year={year} /> : <PeopleView key={loads} find={findPeople} owner={owner} orgs={orgs.data ?? undefined} orgsError={orgs.error ?? undefined} />}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={() => {}} onDeleted={() => {}} />
    </div>
  )
}
