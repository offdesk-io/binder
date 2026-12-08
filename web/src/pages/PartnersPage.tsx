import { Alert, Button, ColumnEmpty, Dropdown, Input, SegmentedControl } from '@tiagopedras/tenon'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { IntroducerKind, Org } from '../api/types'
import { useNewOrg } from '../app/newOrg'
import { useSession } from '../app/session'
import { Loading } from '../components/Loading'
import { OrgDrawer } from '../components/OrgDrawer'
import { saveErrorText } from '../lib/forms'
import { statusesOf } from '../lib/kinds'
import { matchesText } from '../lib/matchesText'
import { byOwner, ownerOptions, useOwnerFilter } from '../lib/ownerFilter'
import { stages, undoMove } from '../lib/pipeline'
import { useApi } from '../lib/useApi'
import { useIsPhone } from '../lib/useIsPhone'
import { useOrgDrawer } from '../lib/useOrgDrawer'
import { usePathChoice, useUrlState, useUrlText } from '../lib/useUrlState'
import { PARTNERS_KIND, PARTNERS_VIEW_KEY, VIEW_WAS, VIEWS, type View } from '../lib/views'
import { PipelineColumns } from './pipeline/PipelineColumns'
import { StageGroup } from './pipeline/StageGroup'
import { COMPANY_HEADS, REFERRER_HEADS, TableHead } from './pipeline/TableHead'

const WORDS: Record<IntroducerKind, { title: string; noun: string; one: string }> = {
  partner: { title: 'Partners', noun: 'partners', one: 'partner' },
  referrer: { title: 'Referrers', noun: 'referrers', one: 'referrer' },
}

/** A saved record replaces its old copy; one that is no longer of the group's kind leaves. */
function place(prev: Org[] | undefined, org: Org, kind: IntroducerKind): Org[] {
  const rest = (prev ?? []).filter((o) => o.id !== org.id)
  return org.kind === kind ? [org, ...rest] : rest
}

/** One group's records, and the move of a card between its stages: shown at once, then saved with only the status. A
 * failed save puts it back; a stale one (409) takes the server's current copy. */
function useGroup(kind: IntroducerKind) {
  const orgs = useApi(() => api.orgs({ kind }), [kind])
  const [moveError, setMoveError] = useState<string>()
  const moving = useRef(new Set<number>())
  const put = (org: Org) => orgs.setData((prev) => place(prev, org, kind))
  async function move(org: Org, status: string) {
    if (status === org.status || moving.current.has(org.id)) return
    moving.current.add(org.id)
    setMoveError(undefined)
    put({ ...org, status })
    try {
      put(await api.patchOrg(org.id, { updated_at: org.updated_at, status }))
    } catch (e) {
      setMoveError(saveErrorText(e))
      const current = e instanceof ApiError && e.status === 409 ? (e.current as Org | undefined) : undefined
      if (current) put(current)
      else orgs.setData((prev) => undoMove(prev, org, status))
    } finally {
      moving.current.delete(org.id)
    }
  }
  return { kind, orgs, put, move, moveError, clearError: () => setMoveError(undefined) }
}

/** Partners and referrers, the two kinds that introduce work: one group at a time, over its own stages, as a list or a board. */
export function PartnersPage() {
  const { meta, me } = useSession()
  const phone = useIsPhone()
  const partners = useGroup('partner')
  const referrers = useGroup('referrer')
  const groups = [partners, referrers]
  const [owner, setOwner] = useOwnerFilter()
  const [find, setFind] = useUrlText()
  const [view, setView] = useUrlState<View>('view', 'list', { values: VIEWS, push: true, remember: PARTNERS_VIEW_KEY, was: VIEW_WAS })
  const [kindInPath, setKindInPath] = usePathChoice(PARTNERS_KIND)
  const kind: IntroducerKind = kindInPath === 'referrers' ? 'referrer' : 'partner'
  const drawer = useOrgDrawer()
  const clearErrors = () => groups.forEach((g) => g.clearError())

  function chooseView(v: View) {
    setView(v)
    clearErrors()
  }

  /** A kind picked on the switch is a new entry; one the page follows (a record of the other kind opened by its link)
   * swaps the kind in the same entry. */
  function chooseKind(k: IntroducerKind, replace = false) {
    setKindInPath(`${k}s`, { replace })
    clearErrors()
  }

  // A failed move's message belongs to the board behind; opening a record moves on from it.
  useEffect(() => { if (drawer.slug) clearErrors() }, [drawer.slug])

  // A record of the other kind brings its group with it, once the lists are in.
  const loaded = !!partners.orgs.data && !!referrers.orgs.data
  useEffect(() => {
    if (!drawer.slug || !loaded) return
    const other = groups.find((g) => g.kind !== kind)
    if (other?.orgs.data?.some((o) => o.slug === drawer.slug)) chooseKind(other.kind, true)
  }, [drawer.slug, loaded])

  /** A new organisation goes under its stage and opens in the drawer, with the filters cleared enough to show its row. */
  function created(o: Org) {
    groups.forEach((g) => g.put(o))
    clearErrors()
    const over = o.kind === 'partner' || o.kind === 'referrer' ? `${PARTNERS_KIND.base}/${o.kind}s` : undefined
    drawer.open(o.slug, [...(find ? ['q'] : []), ...(byOwner([o], owner).length === 0 ? ['owner'] : [])], over)
  }
  const add = useNewOrg(created)

  const error = partners.orgs.error ?? referrers.orgs.error
  if (error) return <Alert tone="error">{error.message}</Alert>
  if (!partners.orgs.data || !referrers.orgs.data) return <Loading />
  const g = groups.find((x) => x.kind === kind) ?? partners
  const filtering = owner !== '' || find.trim() !== ''

  return (
    <div className="tn-stack">
      <h1 className="tn-custom-sr-only">Partners &amp; referrers</h1>
      <div className="tn-custom-filterbar">
        <Dropdown className="tn-custom-filter" aria-label="Handled by" value={owner} onChange={setOwner}
          options={ownerOptions(g.orgs.data ?? [], me.email, owner, meta.owners)} />
        <SegmentedControl aria-label="Kind" value={kind} onChange={(k) => chooseKind(k)}
          options={[{ value: 'partner', label: 'Partners' }, { value: 'referrer', label: 'Referrers' }]} />
        <SegmentedControl aria-label="View" value={view} onChange={chooseView}
          options={[{ value: 'list', label: 'List' }, { value: 'board', label: 'Board' }]} />
        <div className="tn-custom-filterbar-end">
          <Input type="search" className="tn-custom-find" aria-label="Filter partners and referrers" placeholder="Filter…"
            value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
      </div>
      {[g].map((g) => {
        const { title, noun, one } = WORDS[g.kind]
        const shown = byOwner(g.orgs.data ?? [], owner).filter((o) => matchesText(o, find))
        const byStage = stages(shown, statusesOf(meta, g.kind))
        const heads = g.kind === 'referrer' ? REFERRER_HEADS : COMPANY_HEADS
        return (
          <section key={g.kind} className="tn-stack" aria-labelledby={`group-${g.kind}`}>
            <div className="tn-custom-group-head">
              <h2 id={`group-${g.kind}`} className="tn-custom-group-title">{title}</h2>
              <Button size="sm" variant="secondary" onClick={() => add({ kind: g.kind })}>+ Add {one}</Button>
            </div>
            {g.moveError && <Alert tone="error">{g.moveError}</Alert>}
            {byStage.every((s) => s.orgs.length === 0) ? (
              <ColumnEmpty>{filtering ? 'Nothing matches these filters.' : `No ${noun} yet.`}</ColumnEmpty>
            ) : view === 'board' ? (
              <PipelineColumns stages={byStage} noun={noun} adds={one} title={`${title} by stage`} columnTitleAs="h3"
                onOpen={(o) => drawer.open(o.slug)} onMove={g.move}
                onAdd={(status) => add({ kind: g.kind, status })} />
            ) : (
              <div className="tn-table-wrap">
                <table className="tn-custom-table tn-custom-pipeline-table" aria-label={`${title} by stage`}>
                  {!phone && <TableHead heads={heads} />}
                  {byStage.map((s) => (
                    <StageGroup key={s.status} kind={g.kind} stage={s} phone={phone} columns={phone ? 1 : heads.length}
                      forceOpen={!!find.trim()} onOpen={(o) => drawer.open(o.slug)} />
                  ))}
                </table>
              </div>
            )}
          </section>
        )
      })}
      <OrgDrawer slug={drawer.slug} onClose={drawer.close} onChanged={(o) => groups.forEach((g) => g.put(o))}
        onDeleted={() => groups.forEach((g) => g.orgs.reload())} />
    </div>
  )
}
