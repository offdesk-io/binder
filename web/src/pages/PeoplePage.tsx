import { Dropdown, Input, SegmentedControl } from '@tiagopedras/tenon'
import { OrgDrawer } from '../components/OrgDrawer'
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
  const yearOptions = years().map(String)
  const [yearText, setYear] = useUrlState<string>('year', yearOptions[0], { values: yearOptions })
  const year = Number(yearText)
  const drawer = useOrgDrawer()

  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Key people</h1>
      <div className="tn-custom-filterbar">
        <SegmentedControl aria-label="View" value={peopleMode} onChange={(m) => choosePeopleMode(m)}
          options={[{ value: 'people', label: 'People' }, { value: 'thanks', label: 'Thanks' }]} />
        <div className="tn-custom-filterbar-end">
          {peopleMode === 'people' ? (
            <Input type="search" className="tn-custom-find" aria-label="Filter people" placeholder="Filter people…"
              value={findPeople} onChange={(e) => setFindPeople(e.target.value)} />
          ) : (
            <Dropdown className="tn-custom-filter" aria-label="Year" value={yearText} onChange={setYear}
              options={yearOptions.map((y) => ({ value: y, label: y }))} />
          )}
        </div>
      </div>
      {peopleMode === 'people' ? <PeopleView find={findPeople} /> : <ThanksView year={year} />}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={() => {}} onDeleted={() => {}} />
    </div>
  )
}
