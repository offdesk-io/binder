import { Alert, Button, ColumnEmpty, DrawerField, DrawerFieldRow, DrawerFields, Field, StepSlider, LinkButton, Tag, useDrawerTools } from '@tiagopedras/tenon'
import { createPortal } from 'react-dom'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { Kind, Org, OrgPatch, TimelineInteraction } from '../../api/types'
import { useSession } from '../../app/session'
import { NextStep } from '../../components/OrgCard'
import { OrgForm } from '../../components/OrgForm'
import { QuickLog } from '../../components/QuickLog'
import { ResearchSection, type Subject } from '../../components/ResearchSection'
import { StatusPicker } from '../../components/StatusPicker'
import { stageColour } from '../../lib/colour'
import { ago, label, money, safeHref } from '../../lib/format'
import { KIND_LABEL, statusesOf } from '../../lib/kinds'
import { ownerName } from '../../lib/owners'
import { sectorLabel } from '../../lib/sectors'
import { orNull, saveErrorText } from '../../lib/forms'
import { SEGMENT_KEY } from '../../lib/pipeline'
import { writeChoice } from '../../lib/remembered'
import { useApi } from '../../lib/useApi'
import { useIsPhone } from '../../lib/useIsPhone'
import { IntroducedSection } from './IntroducedSection'
import { PeopleSection } from './PeopleSection'
import { PersonCard } from './PersonCard'
import { PlannedSteps } from './PlannedSteps'
import { FrameContext, Section, type Frame } from './Section'
import { TimelineSection } from './TimelineSection'
import { WorkSection } from './WorkSection'

/** The facts under the overview, value and last contact first. */
function facts(org: Org, inDrawer: boolean): [string, ReactNode][] {
  const all: [string, ReactNode][] = [
    ['Next step', org.next_step ? <NextStep org={org} /> : null],
    ['Value', org.value_estimate != null ? money(org.value_estimate) : null],
    ['Last contact', ago(org.last_contact)],
    ['Sector', org.sector ? sectorLabel(org.sector) : null],
    ['Size', org.size],
    ['Location', org.location],
    ['Source', org.source],
    ['Tags', org.tags.length ? org.tags.map((t) => <Tag key={t}>{t}</Tag>) : null],
  ]
  // In the drawer Next step and Tags are editable fields above these, so they are not listed twice.
  return all.filter(([k, v]) => v && !(inDrawer && (k === 'Next step' || k === 'Tags')))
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

/** A text or date field that saves what was typed when focus leaves it or Enter is pressed (a date, when it changes),
 * and only if it differs from the record. Shows the record's value again when the save is refused. While a save is
 * running, this field's or another's (`busy`), the field stays open, and the latest value typed is saved once it
 * ends, against the record that save brought back. A new record never replaces typing that has not been sent. */
function SaveField({ label: name, hint, type, value, busy, locked, onSave, onUnsaved }: {
  label: string
  hint?: string
  type?: 'date'
  value: string
  busy?: boolean
  /** Closed to typing, while something else is about to replace the value. */
  locked?: boolean
  onSave: (value: string) => Promise<unknown>
  /** Told whether what is in the field differs from the record. */
  onUnsaved?: (unsaved: boolean) => void
}) {
  const [draft, setDraft] = useState(value)
  const [queued, setQueued] = useState<string>()
  const [running, setRunning] = useState(false)
  // A new record shows its value, unless the field holds typing of its own: something other than the last record's
  // value or what was last sent from here, or a value waiting to be saved.
  const shown = useRef(value)
  const sent = useRef<string>()
  useEffect(() => {
    const before = shown.current
    shown.current = value
    if (queued === undefined && (draft.trim() === before.trim() || draft === sent.current)) setDraft(value)
    sent.current = undefined
  }, [value])
  // Enter and then the blur it causes must save once: the second waits, and is dropped if it matches the record.
  const inflight = useRef(false)
  const commit = async (v: string) => {
    if (v.trim() === value.trim()) return
    if (inflight.current || busy) {
      setQueued(v)
      return
    }
    inflight.current = true
    sent.current = v
    setRunning(true)
    try {
      // Refused: back to the record's value, unless something else has been typed since.
      if (!(await onSave(v))) setDraft((d) => (d === v ? shown.current : d))
    } finally {
      inflight.current = false
      setRunning(false)
    }
  }
  const unsaved = queued !== undefined || draft.trim() !== value.trim()
  useEffect(() => { onUnsaved?.(unsaved) }, [unsaved])
  // Once nothing is saving, the waiting value goes, through this render's commit (the new record and its updated_at).
  useEffect(() => {
    if (queued === undefined || busy || running) return
    setQueued(undefined)
    void commit(queued)
  }, [queued, busy, running])
  return (
    <Field
      label={name}
      hint={hint}
      type={type}
      disabled={locked}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        if (type === 'date') void commit(e.target.value)
      }}
      onBlur={() => { if (type !== 'date') void commit(draft) }}
      onKeyDown={(e) => { if (e.key === 'Enter' && type !== 'date') void commit(draft) }}
    />
  )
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
  const toolsSlot = useDrawerTools()
  const navigate = useNavigate()
  const { meta } = useSession()
  const contacts = useApi(() => api.contacts(org.id), [org.id])
  const timeline = useApi(() => api.timeline(org.id), [org.id])
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [moved, setMoved] = useState<string>()
  const [log, setLog] = useState<'new' | TimelineInteraction>()
  const afterStep = () => {
    timeline.reload()
    reloadOrg() // the next step may have moved
  }
  const planned = <PlannedSteps org={org} onChanged={afterStep} />
  const afterLog = () => {
    setLog(undefined)
    timeline.reload()
    reloadOrg() // last_contact moves
  }
  const siteHref = safeHref(org.website)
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
    setHeld(false)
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

  // Mark done clears both Next step fields, so it never runs over typing that has not been saved. The press leaves
  // focus where it is (a blur would save, and could move the button from under the pointer). With typing unsaved the
  // press then saves it and is refused, to be made again on what was saved.
  const unsaved = useRef({ step: false, due: false })
  const [held, setHeld] = useState(false)
  const [marking, setMarking] = useState(false)
  const inMark = useRef(false)
  async function markDone() {
    if (inMark.current) return
    if (unsaved.current.step || unsaved.current.due || busy) {
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
      setHeld(true) // after the blur, whose save clears it
      return
    }
    inMark.current = true
    setMarking(true)
    try {
      await write(() => api.nextStepDone(org.id, { updated_at: org.updated_at }))
    } finally {
      inMark.current = false
      setMarking(false)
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

  /** Back to where this kind of record lives: Clients for a client, the Pipeline's leads for a lead, and Partners &
   * referrers for the rest. */
  function goAfterDelete() {
    if (org.kind === 'client') return navigate('/clients')
    if (org.kind !== 'lead') return navigate('/partners')
    writeChoice(SEGMENT_KEY, org.kind)
    navigate('/pipeline')
  }

  const caption = (
    <p className="tenon-caption tn-custom-faint">
      {label(org.kind)} · handled by {ownerName(meta.owners, org.owner_email)}
      {org.introduced_by && <> · Introduced by <Link to={`/o/${org.introduced_by.slug}`}>{org.introduced_by.name}</Link></>}
      {org.website && <> · {siteLink}</>}
      {orgPhone && <> · {orgPhone}</>}
    </p>
  )

  const overview = (
    <Section id="overview" title="Overview">
      {frame === 'drawer' && (
        <>
          <DrawerFieldRow>
            <DrawerField label="Type">{label(org.kind)}</DrawerField>
            <DrawerField label="Handled by">{ownerName(meta.owners, org.owner_email)}</DrawerField>
          </DrawerFieldRow>
          {org.website && orgPhone ? (
            <DrawerFieldRow>
              <DrawerField label="Website">{siteLink}</DrawerField>
              <DrawerField label="Phone">{orgPhone}</DrawerField>
            </DrawerFieldRow>
          ) : org.website ? (
            <DrawerField label="Website">{siteLink}</DrawerField>
          ) : orgPhone && (
            <DrawerField label="Phone">{orgPhone}</DrawerField>
          )}
          {org.introduced_by && (
            <DrawerField label="Introduced by"><Link to={`/o/${org.introduced_by.slug}`}>{org.introduced_by.name}</Link></DrawerField>
          )}
          <DrawerFieldRow>
            <SaveField label="Next step" value={org.next_step ?? ''} busy={busy} locked={marking} onSave={(v) => save({ next_step: orNull(v) })}
              onUnsaved={(u) => { unsaved.current.step = u }} />
            <SaveField label="Next step due" type="date" value={org.next_step_due ?? ''} busy={busy} locked={marking} onSave={(v) => save({ next_step_due: v || null })}
              onUnsaved={(u) => { unsaved.current.due = u }} />
          </DrawerFieldRow>
          {org.next_step && (
            <div className="tn-stack">
              <div className="tn-cluster">
                <Button size="sm" variant="secondary" onMouseDown={(e) => e.preventDefault()} onClick={() => void markDone()}>Mark done</Button>
              </div>
              {held && (
                <Alert tone="warning" actions={<Button size="sm" variant="secondary" onClick={() => setHeld(false)}>Dismiss</Button>}>
                  Not marked done yet, because a change was still unsaved. Check the next step, then press Mark done again.
                </Alert>
              )}
            </div>
          )}
          <SaveField
            label="Tags"
            hint="Separated by commas"
            value={org.tags.join(', ')}
            busy={busy}
            onSave={(v) => save({ tags: v.split(',').map((t) => t.trim()).filter(Boolean) })}
          />
        </>
      )}
      {org.summary ? <p className="tenon-body tn-custom-body">{org.summary}</p> : <ColumnEmpty>No summary yet.</ColumnEmpty>}
      <dl className="tn-custom-facts">
        {facts(org, frame === 'drawer').map(([k, v]) => (
          <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>
        ))}
      </dl>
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
      <QuickLog
        open={log !== undefined}
        orgId={org.id}
        contacts={contacts.data}
        initial={log === 'new' ? undefined : log}
        onClose={() => setLog(undefined)}
        onSaved={afterLog}
      />
    </>
  )

  if (frame === 'drawer') {
    // The tools go up into the drawer's head so they stay put while the body scrolls. They are still this
    // component's own elements (a portal keeps their state, handlers and context here); outside a Drawer there is
    // no slot, and they stay in the body.
    const tools = (
      <>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
        <Link className="tenon-button tenon-button--ghost tenon-button--sm" to={`/o/${org.slug}`}>Open page</Link>
      </>
    )
    return (
      <FrameContext.Provider value="drawer">
        <div className="tn-stack">
          {toolsSlot === undefined ? (
            <div className="tn-cluster tn-custom-drawer-tools">{tools}</div>
          ) : (
            toolsSlot && createPortal(tools, toolsSlot)
          )}
          {(notice ?? refreshError) && <Alert tone="error">{notice ?? `Could not refresh: ${refreshError}`}</Alert>}
          {moved && (
            <Alert tone="warning" actions={<Button size="sm" variant="secondary" onClick={() => setMoved(undefined)}>Dismiss</Button>}>
              {moved}
            </Alert>
          )}
          <DrawerField label="Kind">
            <StepSlider
              aria-label="Kind"
              steps={kindSteps(org.kind)}
              value={org.kind}
              disabled={busy}
              selectOnNarrow
              onChange={(k) => void changeKind(k)}
            />
          </DrawerField>
          <DrawerField label="Stage">
            <StepSlider
              aria-label="Status"
              steps={statusesOf(meta, org.kind).map((st) => ({ value: st, label: label(st) }))}
              value={org.status}
              disabled={busy}
              selectOnNarrow
              onChange={(st) => void changeStatus(st)}
            />
          </DrawerField>
          <DrawerFields
            side={(
              <>
                <TimelineSection items={timeline} contacts={contacts.data ?? []} onEdit={setLog} limit={5} moreHref={`/o/${org.slug}`} onLog={() => setLog('new')} planned={planned} />
                <ResearchSection subject={researched} orgId={org.id} people={contacts} />
                {meta.bench && <WorkSection orgId={org.id} slug={org.slug} noun={noun} />}
              </>
            )}
          >
            {isReferrer && <PersonCard org={org} />}
            {overview}
            <IntroducedSection org={org} />
            {!isReferrer && <PeopleSection orgId={org.id} contacts={contacts} onChanged={timeline.reload} />}
          </DrawerFields>
        </div>
        {forms}
      </FrameContext.Provider>
    )
  }

  return (
    <FrameContext.Provider value="page">
      <div className="tn-stack">
        <header className="tn-stack tn-custom-stage" style={{ '--tn-stage': stageColour(org.status).mark } as CSSProperties}>
          <div className="tn-toolbar">
            <div className="tn-cluster tn-custom-title">
              <h1 className="tenon-heading-3">{org.name}</h1>
              <StatusPicker org={org} aria="Status" onChange={(s) => void changeStatus(s)} disabled={busy} />
            </div>
            <div className="tn-cluster">
              {!phone && <Button size="sm" variant="primary" onClick={() => setLog('new')}>Log</Button>}
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
              {meta.ai && <LinkButton size="sm" variant="ghost" href="#research">Research</LinkButton>}
              {!phone && primary?.phone && <LinkButton size="sm" variant="ghost" href={`tel:${primary.phone}`}>Call {primary.name}</LinkButton>}
              {primary?.email && <LinkButton size="sm" variant="ghost" href={`mailto:${primary.email}`}>Email {primary.name}</LinkButton>}
            </div>
          </div>
          {caption}
          {(notice ?? refreshError) && <Alert tone="error">{notice ?? `Could not refresh this page: ${refreshError}`}</Alert>}
        </header>

        <div className="tn-grid tn-custom-split">
          <div className="tn-col-8 tn-stack">
            {isReferrer && <PersonCard org={org} />}
            {overview}
            <IntroducedSection org={org} />
            <TimelineSection items={timeline} contacts={contacts.data ?? []} onEdit={setLog} planned={planned} />
            <ResearchSection subject={researched} orgId={org.id} people={contacts} />
          </div>
          <div className="tn-col-4 tn-stack">
            {!isReferrer && <PeopleSection orgId={org.id} contacts={contacts} onChanged={timeline.reload} />}
            {meta.bench && <WorkSection orgId={org.id} slug={org.slug} noun={noun} />}
          </div>
        </div>

        {phone && (
          <div className="tn-custom-bar">
            <Button variant="primary" onClick={() => setLog('new')}>Log</Button>
            {primary?.phone && <LinkButton variant="secondary" href={`tel:${primary.phone}`}>Call</LinkButton>}
          </div>
        )}

        {forms}
      </div>
    </FrameContext.Provider>
  )
}
