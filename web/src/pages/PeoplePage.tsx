import { Dropdown, Input, SegmentedControl } from '@tiagopedras/tenon'
import { useState } from 'react'
import { OrgDrawer } from '../components/OrgDrawer'
import { readChoice, writeChoice } from '../lib/remembered'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { PeopleView } from './people/PeopleView'
import { ThanksView, years } from './people/ThanksView'

/** The view switch reads People (the key people) and Thanks (the year-end checklist). */
type PeopleMode = 'people' | 'thanks'
const PEOPLE_VIEW_KEY = 'binder.people.view'
const PEOPLE_MODES: readonly PeopleMode[] = ['people', 'thanks']

export function PeoplePage() {
  const [peopleMode, setPeopleMode] = useState<PeopleMode>(() => readChoice(PEOPLE_VIEW_KEY, PEOPLE_MODES, 'people'))
  const [findPeople, setFindPeople] = useState('')
  const [year, setYear] = useState(() => new Date().getFullYear())
  const drawer = useOrgDrawer()

  function choosePeopleMode(m: PeopleMode) {
    setPeopleMode(m)
    writeChoice(PEOPLE_VIEW_KEY, m)
  }

  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Key people</h1>
      <div className="tn-custom-filterbar">
        <SegmentedControl aria-label="View" value={peopleMode} onChange={choosePeopleMode}
          options={[{ value: 'people', label: 'People' }, { value: 'thanks', label: 'Thanks' }]} />
        <div className="tn-custom-filterbar-end">
          {peopleMode === 'people' ? (
            <Input type="search" className="tn-custom-find" aria-label="Filter people" placeholder="Filter people…"
              value={findPeople} onChange={(e) => setFindPeople(e.target.value)} />
          ) : (
            <Dropdown className="tn-custom-filter" aria-label="Year" value={String(year)} onChange={(v) => setYear(Number(v))}
              options={years().map((y) => ({ value: String(y), label: String(y) }))} />
          )}
        </div>
      </div>
      {peopleMode === 'people' ? <PeopleView find={findPeople} /> : <ThanksView year={year} />}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={() => {}} onDeleted={() => {}} />
    </div>
  )
}
