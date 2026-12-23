import { Facts } from '@/components/ui/facts'
import { SheetField, SheetFieldRow, SheetFields } from '@/components/ui/sheet-fields'
import { useSheetTools } from '@/components/ui/sheet-panel'
import { StepSlider } from '@/components/ui/step-slider'
import { Button, buttonVariants } from '@/components/ui/button'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertDescription, AlertActions } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { createPortal } from 'react-dom'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { Kind, Org, OrgPatch, Step, TimelineInteraction } from '../../api/types'
import { useSession } from '../../app/session'
import { useTheme } from '@/components/theme-provider'
import { OrgForm } from '../../components/OrgForm'
import { StepModal, type StepKind } from '../../components/StepModal'
import { ResearchSection, type Subject } from '../../components/ResearchSection'
import { StatusPicker } from '../../components/StatusPicker'
import { stageColour } from '../../lib/colour'
import { ago, label, money, safeHref } from '../../lib/format'
import { KIND_LABEL, statusesOf } from '../../lib/kinds'
import { ownerName } from '../../lib/owners'
import { sectorLabel } from '../../lib/sectors'
import { saveErrorText } from '../../lib/forms'
import { CAPTION, CLUSTER, MAIN_COL, PAGE_TITLE, SIDE_COL, SPLIT, STACK, TOOLBAR } from '../../lib/classes'
import { useApi } from '../../lib/useApi'
import { useIsPhone } from '../../lib/useIsPhone'
import { IntroducedSection } from './IntroducedSection'
import { PeopleSection } from './PeopleSection'
import { PersonCard } from './PersonCard'
import { NextStepsSection } from './NextStepsSection'
import { SuggestionsSection } from './SuggestionsSection'
import { FrameContext, Section, type Frame } from './Section'
import { TimelineSection } from './TimelineSection'
import { WorkSection } from './WorkSection'

/** The facts under the overview, value and last contact first. */
function facts(org: Org, inDrawer: boolean): [string, ReactNode][] {
  const all: [string, ReactNode][] = [
    ['Value', org.value_estimate != null ? money(org.value_estimate) : null],
    ['Last contact', ago(org.last_contact)],
    ['Sector', org.sector ? sectorLabel(org.sector) : null],
    ['Size', org.size],
    ['Location', org.location],
    ['Source', org.source],
    ['Tags', org.tags.length ? org.tags.map((t) => <ToneBadge key={t}>{t}</ToneBadge>) : null],
  ]
  // In the drawer Tags has its own slot above these, so it is not listed twice.
  return all.filter(([k, v]) => v && !(inDrawer && k === 'Tags'))
}

/** What a kind change took off the record, read from it before and after: a partner has no introducer, and a lead or
 * client introduces nobody. */
function clearedBy(before: Org, after: Org): string[] {
  const out: string[] = []
  if (before.introduced_by_id != null && after.introduced_by_id == null) out.push('introducer')
  const unlinked = before.introduced.length - after.introduced.length
  if (unlinked > 0) out.push(`the link from ${unlinked} record${unlinked === 1 ? '' : 's'} it introduced`)
  return out
}

/** Kinds a drawer can switch between. A client shows as itself, as the last step, and picking it does nothing. A
 * referrer is a person and the rest are companies, and the API refuses a move between the two, so a referrer shows
 * only itself and a company never offers referrer. */
function kindSteps(kind: Kind) {
  const kinds: Kind[] = kind === 'referrer' ? ['referrer'] : kind === 'client' ? ['lead', 'partner', 'client'] : ['lead', 'partner']
  return kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))
}

interface Props {
  /** On its own page, or in the drawer over a list. */
  frame: Frame
  org: Org
  setOrg: (o: Org) => void
  reloadOrg: () => void
  refreshError?: string
  /** Told whenever a new record arrives after the first (a status change, an edit, a conflict's current version, a
   * reload after a log or a failed save), so a list behind can update. */
  onChanged?: (org: Org) => void
  /** In the drawer, what happens once the organisation is deleted. Without it, and on the page, it goes to the list. */
  onDeleted?: () => void
}

/** One organisation: its header and sections, drawn for its own page or for the drawer. */
export function OrgDetail({ frame, org, setOrg, reloadOrg, refreshError, onChanged, onDeleted }: Props) {
  const phone = useIsPhone()
  const { theme } = useTheme()
  const toolsSlot = useSheetTools()
  const navigate = useNavigate()
  const { meta } = useSession()
  const contacts = useApi(() => api.contacts(org.id), [org.id])
  const timeline = useApi(() => api.timeline(org.id), [org.id])
  const suggestions = useApi(() => api.orgSuggestions(org.id), [org.id])
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [moved, setMoved] = useState<string>()
  const [form, setForm] = useState<{ kind: StepKind; log?: TimelineInteraction; step?: Step }>()
  const afterChange = () => {
    timeline.reload()
    reloadOrg() // last_contact and the next step move
  }
  const afterSave = () => {
    setForm(undefined)
    afterChange()
  }
  const nextSteps = (
    <>
      <SuggestionsSection
        messages={suggestions.data}
        error={suggestions.error}
        onChanged={() => { suggestions.reload(); afterChange() }}
      />
      <NextStepsSection
      org={org}
      contacts={contacts.data}
      onAdd={() => setForm({ kind: 'next' })}
      onEdit={(step) => setForm({ kind: 'next', step })}
      onChanged={afterChange}
      />
    </>
  )
  const siteHref = safeHref(org.website)
  const empty = <span className="text-muted-foreground">—</span>
  const siteLink = siteHref ? <a href={siteHref} target="_blank" rel="noreferrer">{org.website}</a> : org.website
  const primary = contacts.data?.find((c) => c.is_primary)
  const isReferrer = org.kind === 'referrer'
  // A referrer is a person, so their research is the person brief of their own contact.
  const researched: Subject = isReferrer && org.person ? { kind: 'contact', id: org.person.contact_id } : { kind: 'org', id: org.id }
  const noun = isReferrer ? 'person' : 'organisation'
  // The organisation's own number. A referrer's is the person's, in its person card.
  const orgPhone = !isReferrer && org.phone ? <a href={`tel:${org.phone}`}>{org.phone}</a> : null

  // Every new record reaches onChanged, whichever path brought it. The ref keeps the effect off the caller's
  // callback identity; `seen` skips the first record, and a StrictMode re-run with the same one.
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged
  const seen = useRef(org)
  useEffect(() => {
    if (seen.current === org) return
    seen.current = org
    onChangedRef.current?.(org)
  }, [org])

  /** Saves a change through the one path every edit takes, with the conflict handling. Gives back the saved record,
   * or nothing when it was refused (the message is in the notice and the record on screen is unchanged). */
  const save = (patch: Omit<OrgPatch, 'updated_at'>) => write(() => api.patchOrg(org.id, { ...patch, updated_at: org.updated_at }))

  async function write(send: () => Promise<Org>): Promise<Org | undefined> {
    if (busy) return undefined
    setBusy(true)
    setNotice(undefined)
    setMoved(undefined)
    try {
      const saved = await send()
      setOrg(saved)
      timeline.reload()
      return saved
    } catch (e) {
      setNotice(saveErrorText(e))
      if (e instanceof ApiError && e.status === 409 && e.current) setOrg(e.current as Org)
      else reloadOrg()
      return undefined
    } finally {
      setBusy(false)
    }
  }

  async function changeStatus(status: string) {
    if (status === org.status) return
    await save({ status })
  }

  /** A new kind takes that kind's first status, so say so, and name what the move cleared. A client cannot be
   * picked here. */
  async function changeKind(kind: string) {
    if (kind === org.kind || kind === 'client') return
    const saved = await save({ kind: kind as Kind })
    if (!saved) return
    const cleared = clearedBy(org, saved)
    setMoved(`${saved.name} moved to ${label(saved.status)} as a ${KIND_LABEL[saved.kind].toLowerCase()}.`
      + (cleared.length ? ` Cleared: ${cleared.join(', ')}.` : ''))
  }

  /** Back to where this kind of record lives: Clients for a client, Leads for a lead, and Partners & referrers, on
   * its own kind, for the rest. */
  function goAfterDelete() {
    if (org.kind === 'client') return navigate('/clients')
    if (org.kind === 'lead') return navigate('/leads')
    navigate(`/partners/${org.kind}s`)
  }

  const caption = (
    <p className={`m-0 ${CAPTION}`}>
      {label(org.kind)} · handled by {ownerName(meta.owners, org.owner_email)}
      {org.introduced_by && <> · Introduced by <Link to={`/o/${org.introduced_by.slug}`}>{org.introduced_by.name}</Link></>}
      {org.website && <> · {siteLink}</>}
      {orgPhone && <> · {orgPhone}</>}
    </p>
  )

  const summary = org.summary
    ? <p className="m-0 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{org.summary}</p>
    : <EmptyNote>No summary yet.</EmptyNote>
  // In the drawer every fact is a small labelled field, two to a row, the figures first. The fields that are always
  // there show a dash when empty; the rest show only when set.
  const overview = (
    <Section id="overview" title="Overview">
      {summary}
      {frame === 'drawer' ? (
        <SheetFieldRow>
          {facts(org, true).map(([k, v]) => <SheetField key={k} label={k}>{v}</SheetField>)}
          <SheetField label="Type">{label(org.kind)}</SheetField>
          <SheetField label="Handled by">{ownerName(meta.owners, org.owner_email)}</SheetField>
          <SheetField label="Website">{siteLink || empty}</SheetField>
          <SheetField label="Phone">{orgPhone || empty}</SheetField>
          <SheetField label="Introduced by">
            {org.introduced_by ? <Link to={`/o/${org.introduced_by.slug}`}>{org.introduced_by.name}</Link> : empty}
          </SheetField>
          <SheetField label="Tags">
            {org.tags.length ? <span className="flex flex-wrap gap-1">{org.tags.map((t) => <ToneBadge key={t}>{t}</ToneBadge>)}</span> : empty}
          </SheetField>
        </SheetFieldRow>
      ) : (
        <Facts>
          {facts(org, false).map(([k, v]) => (
            <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>
          ))}
        </Facts>
      )}
    </Section>
  )

  const forms = (
    <>
      <OrgForm
        open={editing}
        org={org}
        onClose={() => setEditing(false)}
        onSaved={(o) => {
          setEditing(false)
          setOrg(o)
          timeline.reload()
        }}
        onDeleted={() => (frame === 'drawer' && onDeleted ? onDeleted() : goAfterDelete())}
      />
      <StepModal
        open={form !== undefined}
        kind={form?.kind ?? 'past'}
        orgId={org.id}
        contacts={contacts.data}
        initial={form?.log}
        initialStep={form?.step}
        onClose={() => setForm(undefined)}
        onSaved={afterSave}
      />
    </>
  )

  // The OFFDESK themes put People in the main column and Timeline beside it. The markup moves, so Tab and a screen
  // reader follow what is seen.
  const swapped = theme === 'offdesk' || theme === 'offdesk-dark'
  const people = !isReferrer && <PeopleSection orgId={org.id} contacts={contacts} onChanged={timeline.reload} />
  const history = <TimelineSection items={timeline} contacts={contacts.data ?? []} onEdit={(log) => setForm({ kind: 'past', log })} onAdd={() => setForm({ kind: 'past' })} />

  if (frame === 'drawer') {
    // The tools go up into the drawer's head so they stay put while the body scrolls. They are still this
    // component's own elements (a portal keeps their state, handlers and context here); outside a Sheet there is
    // no slot, and they stay in the body.
    const tools = (
      <>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
        <Link data-slot="button" to={`/o/${org.slug}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Open page</Link>
      </>
    )
    return (
      <FrameContext.Provider value="drawer">
        <div className={STACK}>
          {toolsSlot === undefined ? (
            <div className={`${CLUSTER} gap-1.5`}>{tools}</div>
          ) : (
            toolsSlot && createPortal(tools, toolsSlot)
          )}
          {(notice ?? refreshError) && <Alert variant="destructive"><AlertDescription>{notice ?? `Could not refresh: ${refreshError}`}</AlertDescription></Alert>}
          {moved && (
            <Alert variant="warning">
              <AlertDescription>{moved}</AlertDescription>
              <AlertActions>
                <Button size="sm" variant="outline" onClick={() => setMoved(undefined)}>Dismiss</Button>
              </AlertActions>
            </Alert>
          )}
          <SheetField label="Kind">
            <StepSlider
              aria-label="Kind"
              steps={kindSteps(org.kind)}
              value={org.kind}
              disabled={busy}
              selectOnNarrow
              onChange={(k) => void changeKind(k)}
            />
          </SheetField>
          <SheetField label="Stage">
            <StepSlider
              aria-label="Status"
              steps={statusesOf(meta, org.kind).map((st) => ({ value: st, label: label(st) }))}
              value={org.status}
              disabled={busy}
              selectOnNarrow
              onChange={(st) => void changeStatus(st)}
            />
          </SheetField>
          <SheetFields
            side={(
              <>
                {nextSteps}
                <TimelineSection
                  items={timeline}
                  contacts={contacts.data ?? []}
                  onEdit={(log) => setForm({ kind: 'past', log })}
                  limit={5}
                  moreHref={`/o/${org.slug}`}
                  onAdd={() => setForm({ kind: 'past' })}
                />
                {meta.bench && <WorkSection orgId={org.id} slug={org.slug} noun={noun} />}
              </>
            )}
          >
            {isReferrer && <PersonCard org={org} />}
            {overview}
            <IntroducedSection org={org} />
            {!isReferrer && <PeopleSection orgId={org.id} contacts={contacts} onChanged={timeline.reload} />}
            <ResearchSection subject={researched} orgId={org.id} people={contacts} />
          </SheetFields>
        </div>
        {forms}
      </FrameContext.Provider>
    )
  }

  return (
    <FrameContext.Provider value="page">
      <div className={STACK}>
        {/* --stage-mark is the same colour for a theme that marks the stage another way. */}
        <header data-slot="org-header" className="flex flex-col gap-2 border-l-[3px] pl-3" style={{ borderLeftColor: stageColour(org.status).mark, '--stage-mark': stageColour(org.status).mark } as CSSProperties}>
          <div data-slot="page-toolbar" className={TOOLBAR}>
            <div className={`${CLUSTER} min-w-0`}>
              <h1 className={PAGE_TITLE}>{org.name}</h1>
              <StatusPicker org={org} aria="Status" onChange={(s) => void changeStatus(s)} disabled={busy} />
            </div>
            <div className={`${CLUSTER} gap-1`}>
              {!phone && <Button data-page-add="" size="sm" variant="default" onClick={() => setForm({ kind: 'past' })}>Add</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
              {meta.ai && <a data-slot="button" href="#research" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Research</a>}
              {!phone && primary?.phone && <a data-slot="button" href={`tel:${primary.phone}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Call {primary.name}</a>}
              {primary?.email && <a data-slot="button" href={`mailto:${primary.email}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Email {primary.name}</a>}
            </div>
          </div>
          {caption}
          {(notice ?? refreshError) && <Alert variant="destructive"><AlertDescription>{notice ?? `Could not refresh this page: ${refreshError}`}</AlertDescription></Alert>}
        </header>

        <div data-sheet="" data-sheet-row="" data-sheet-loose="" className={SPLIT}>
          <div data-sheet-stack="" className={MAIN_COL}>
            {isReferrer && <PersonCard org={org} />}
            {overview}
            <IntroducedSection org={org} />
            {nextSteps}
            {swapped ? people : history}
            <ResearchSection subject={researched} orgId={org.id} people={contacts} />
          </div>
          <div data-sheet-stack="" className={SIDE_COL}>
            {swapped ? history : people}
            {meta.bench && <WorkSection orgId={org.id} slug={org.slug} noun={noun} />}
          </div>
        </div>

        {phone && (
          <div data-slot="page-bar" className="fixed inset-x-0 bottom-14 z-10 flex gap-2 border-t bg-background px-4 py-2 [&>*]:flex-1">
            <Button data-page-add="" variant="default" onClick={() => setForm({ kind: 'past' })}>Add</Button>
            {primary?.phone && <a data-slot="button" href={`tel:${primary.phone}`} className={buttonVariants({ variant: 'outline' })}>Call</a>}
          </div>
        )}

        {forms}
      </div>
    </FrameContext.Provider>
  )
}
