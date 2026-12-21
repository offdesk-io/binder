import { SheetSection } from '@/components/ui/sheet-section'
import { Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Dropdown } from '@/components/ui/dropdown'
import { FormField, FormFieldGroup, FormFieldLabel } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Kind, Org, OrgFields, OrgPatch, Owner, PersonFields, SearchHit, Who } from '../api/types'
import type { NewOrgPreset } from '../app/newOrg'
import { useSession } from '../app/session'
import { changed, orNull, saveErrorText, text } from '../lib/forms'
import { ownerName } from '../lib/owners'
import { SECTOR_LABEL, sectorLabel } from '../lib/sectors'
import { ConfirmDelete } from './ConfirmDelete'
import { PersonName } from './PersonName'

export interface OrgFormState {
  name: string
  kind: Kind
  /** The introducer's id as text, or '' for none. */
  introduced_by: string
  owner_email: string
  website: string
  /** The organisation's own number; a referrer's is `person_phone`. */
  phone: string
  sector: string
  size: string
  location: string
  source: string
  /** Separated by commas. */
  tags: string
  value: string
  summary: string
  /** A referrer's only: where the person works. */
  works_at: string
  /** A referrer's own details, kept on its primary contact. */
  person_email: string
  person_phone: string
  person_linkedin: string
}

/** The form's text for an organisation, or for a new one handled by `me` when they are on the team list. */
export function orgForm(org: Org | undefined, me: Who, owners: Owner[]): OrgFormState {
  return {
    name: text(org?.name),
    kind: org?.kind ?? 'lead',
    introduced_by: org?.introduced_by_id == null ? '' : String(org.introduced_by_id),
    owner_email: org ? text(org.owner_email) : owners.some((o) => o.email === me.email) ? me.email : '',
    website: text(org?.website),
    phone: text(org?.phone),
    sector: text(org?.sector),
    size: text(org?.size),
    location: text(org?.location),
    source: text(org?.source),
    tags: org?.tags.join(', ') ?? '',
    value: org?.value_estimate == null ? '' : String(org.value_estimate),
    summary: text(org?.summary),
    works_at: text(org?.works_at),
    person_email: text(org?.person?.email),
    person_phone: text(org?.person?.phone),
    person_linkedin: text(org?.person?.linkedin_url),
  }
}

/** What the form writes to the record. A referrer is a person: it has no website, size, sector or value, so the body
 * leaves them out rather than sending them, and only a referrer's body has works-at. */
export type OrgBody = Omit<OrgFields, 'website' | 'size' | 'sector' | 'phone' | 'value_estimate' | 'next_step' | 'next_step_due'>
  & Partial<Pick<OrgFields, 'website' | 'size' | 'sector' | 'phone' | 'value_estimate'>> & {
  works_at?: string | null
}

export function orgBody(f: OrgFormState): OrgBody {
  const value = f.value.trim() === '' ? null : Number(f.value)
  const company = f.kind === 'referrer'
    ? { works_at: orNull(f.works_at) }
    : {
        website: orNull(f.website), phone: orNull(f.phone), sector: orNull(f.sector), size: orNull(f.size),
        value_estimate: value !== null && Number.isFinite(value) ? value : null,
      }
  return {
    name: f.name.trim(),
    owner_email: orNull(f.owner_email),
    ...company,
    location: orNull(f.location),
    source: orNull(f.source),
    tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
    summary: orNull(f.summary),
  }
}

/** A referrer's person fields as the form has them. */
function personBody(f: OrgFormState): PersonFields {
  return { email: orNull(f.person_email), phone: orNull(f.person_phone), linkedin_url: orNull(f.person_linkedin) }
}

const KINDS: { value: Kind; label: string }[] = [
  { value: 'lead', label: 'Lead' },
  { value: 'client', label: 'Client' },
  { value: 'partner', label: 'Partner' },
  { value: 'referrer', label: 'Referrer' },
]

/** The kinds a record can take. A referrer is a person and the rest are companies, and the API refuses a move
 * between the two, so a form offers only the kinds on its own side. */
function kindOptions(referrer: boolean) {
  return KINDS.filter((k) => (k.value === 'referrer') === referrer)
}

/** What a new record is first: a company (a lead, client or partner) or a person (a referrer). */
const NEW_AS: { value: 'company' | 'person'; label: string }[] = [
  { value: 'company', label: 'Company' },
  { value: 'person', label: 'Person' },
]

/** Only a lead or client is introduced by someone. */
const isIntroduced = (kind: Kind) => kind === 'lead' || kind === 'client'

interface Props {
  open: boolean
  /** Left out for a new organisation. */
  org?: Org
  /** For a new organisation: the kind and stage it starts with. The stage is set right after it is created. */
  preset?: NewOrgPreset
  onClose: () => void
  onSaved: (org: Org) => void
  /** Given only where deleting makes sense; the Delete button shows only then. */
  onDeleted?: () => void
}

/** None, then every partner and referrer except the record itself. The record's current introducer stays listed even if
 * the list has not loaded. */
function introducerOptions(all: Org[], base: Org | undefined) {
  const list = all.filter((o) => o.id !== base?.id)
  const current = base?.introduced_by
  if (current && !list.some((o) => o.id === current.id)) list.push({ id: current.id, name: current.name, kind: current.kind } as Org)
  return [
    { value: '', label: 'None' },
    ...list.map((o) => ({ value: String(o.id), label: `${o.name} (${o.kind})` })),
  ]
}

/** Nobody, then everyone on the team list by name. A person who handles this record but has left the list stays
 * listed, so saving does not quietly clear them. */
function handledByOptions(owners: Owner[], base: Org | undefined) {
  const list = owners.map((o) => ({ value: o.email, label: o.name }))
  const current = base?.owner_email
  if (current && !list.some((o) => o.value === current)) list.push({ value: current, label: ownerName(owners, current) })
  return [{ value: '', label: 'Nobody' }, ...list]
}

/** None, then the sectors by name. A value the list no longer has stays listed for the record that carries it. */
function sectorOptions(sectors: string[], base: Org | undefined) {
  const list = sectors.map((s) => ({ value: s, label: SECTOR_LABEL[s] ?? s }))
  const current = base?.sector
  if (current && !sectors.includes(current)) list.push({ value: current, label: sectorLabel(current) })
  return [{ value: '', label: 'None' }, ...list]
}

export function OrgForm({ open, org, preset, onClose, onSaved, onDeleted }: Props) {
  const { me, meta } = useSession()
  const [base, setBase] = useState(org)
  const [form, setForm] = useState(() => orgForm(org, me, meta.owners))
  const [error, setError] = useState<string>()
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [introducers, setIntroducers] = useState<Org[]>([])
  // The contact a new referrer was copied from, while the name is still theirs.
  const [picked, setPicked] = useState<{ name: string; company: string }>()
  const [picking, setPicking] = useState(false)
  // Which pick is current: an answer for an earlier one, or for a form since reset, is dropped.
  const pickNo = useRef(0)
  // The kind a switch back to Company returns to.
  const companyKind = useRef<Kind>('lead')

  // The partners and referrers a lead or client can be introduced by. A failed load leaves the picker with None.
  useEffect(() => {
    if (!open) return
    let live = true
    Promise.all([api.orgs({ kind: 'partner', sort: 'name' }), api.orgs({ kind: 'referrer', sort: 'name' })]).then(
      ([partners, referrers]) => { if (live) setIntroducers([...partners, ...referrers]) },
      () => {},
    )
    return () => { live = false }
  }, [open])

  // Before the browser paints, so a person's form never shows the company's name box first, to be swapped out under
  // whoever has started typing in it.
  useLayoutEffect(() => {
    if (!open) return
    setBase(org)
    const fresh = orgForm(org, me, meta.owners)
    setForm(!org && preset?.kind ? { ...fresh, kind: preset.kind } : fresh)
    companyKind.current = preset?.kind && preset.kind !== 'referrer' ? preset.kind : 'lead'
    pickNo.current += 1
    setPicked(undefined)
    setPicking(false)
    setError(undefined)
    setNameError(undefined)
  }, [open, org, preset, me, meta.owners])

  const referrer = form.kind === 'referrer'
  const set = (k: keyof OrgFormState) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  function chooseNewAs(as: 'company' | 'person') {
    if ((as === 'person') === referrer) return
    if (as === 'person') companyKind.current = form.kind
    setForm((f) => ({ ...f, kind: as === 'person' ? 'referrer' : companyKind.current }))
  }

  function typeName(name: string) {
    pickNo.current += 1
    setPicking(false)
    setForm((f) => ({ ...f, name }))
  }

  /** A new referrer takes copies of an existing contact's details. The contact stays as it is, at its company. */
  async function copyContact(hit: SearchHit) {
    const no = ++pickNo.current
    setForm((f) => ({ ...f, name: hit.title }))
    setPicked(undefined)
    setPicking(true)
    setError(undefined)
    try {
      const c = await api.contact(hit.id)
      if (no !== pickNo.current) return
      setForm((f) => ({
        ...f, name: c.name, person_email: text(c.email), person_phone: text(c.phone),
        person_linkedin: text(c.linkedin_url), works_at: c.org_name,
      }))
      setPicked({ name: c.name, company: c.org_name })
    } catch (e) {
      if (no === pickNo.current) setError(saveErrorText(e))
    } finally {
      if (no === pickNo.current) setPicking(false)
    }
  }

  async function save() {
    if (busy || picking) return
    if (form.name.trim() === '') {
      setNameError('Name is required')
      return
    }
    setNameError(undefined)
    setBusy(true)
    setError(undefined)
    try {
      const body = orgBody(form)
      let saved: Org
      const introducer = isIntroduced(form.kind) && form.introduced_by !== '' ? Number(form.introduced_by) : null
      if (base) {
        const diff: Omit<OrgPatch, 'updated_at'> = changed<OrgBody>(base, body)
        if (form.kind !== base.kind) diff.kind = form.kind
        // Only the person fields that changed, and only on a referrer: any other kind refuses them.
        if (form.kind === 'referrer') {
          const was: PersonFields = { email: base.person?.email ?? null, phone: base.person?.phone ?? null, linkedin_url: base.person?.linkedin_url ?? null }
          const diffPerson = changed<PersonFields>(was, personBody(form))
          if (Object.keys(diffPerson).length > 0) diff.person = diffPerson
        }
        // A partner or referrer has no introducer: the server clears it, so nothing is sent.
        if (isIntroduced(form.kind) && introducer !== base.introduced_by_id) diff.introduced_by_id = introducer
        saved = Object.keys(diff).length === 0
          ? base
          : await api.patchOrg(base.id, { ...diff, updated_at: base.updated_at })
      } else {
        const given = Object.fromEntries(Object.entries(personBody(form)).filter(([, v]) => v !== null))
        saved = await api.createOrg({
          ...body,
          kind: form.kind,
          // A column's add button starts the record in that column's stage, in the same request.
          ...(preset?.status && form.kind === preset.kind ? { status: preset.status } : {}),
          ...(introducer === null ? {} : { introduced_by_id: introducer }),
          ...(form.kind === 'referrer' && Object.keys(given).length > 0 ? { person: given } : {}),
        })
      }
      onSaved(saved)
    } catch (e) {
      setError(saveErrorText(e))
      if (e instanceof ApiError && e.status === 409 && e.current) {
        const current = e.current as Org
        setBase(current)
        setForm(orgForm(current, me, meta.owners))
      }
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!base || busy) return
    setBusy(true)
    try {
      await api.deleteOrg(base.id)
      onDeleted?.()
    } catch (e) {
      setError(saveErrorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <ModalContent size="md" onSubmitKey={() => void save()}>
        <ModalHeader title={base ? `Edit ${base.name}` : referrer ? 'Add person' : 'New organisation'} />
        <ModalBody>
          <form id="org-form" className="tn-stack" onSubmit={(e) => { e.preventDefault(); void save() }}>
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            {!base && (
              <FormFieldGroup>
                <FormFieldLabel>Company or person</FormFieldLabel>
                <SegmentedControl aria-label="Company or person" value={referrer ? 'person' : 'company'} onChange={chooseNewAs} options={NEW_AS} />
              </FormFieldGroup>
            )}
            <SheetSection title="General" collapsible={false} layout="form">
              {!base && referrer ? (
                <>
                  <PersonName value={form.name} error={nameError} onChange={typeName} onPick={(h) => void copyContact(h)} />
                  {picked && picked.name === form.name && (
                    <p className="tenon-caption tn-custom-faint tn-custom-also" role="status">Also a contact at {picked.company}</p>
                  )}
                </>
              ) : (
                <FormField label="Name" required error={nameError} value={form.name} onChange={set('name')} autoFocus />
              )}
              <FormField label="Summary" multiline rows={3} value={form.summary} onChange={set('summary')} />
              {referrer && <FormField label="Works at" value={form.works_at} onChange={set('works_at')} />}
            </SheetSection>
            <SheetSection title="Details" collapsible={false} layout="form">
              {(base || !referrer) && (
                <FormFieldGroup>
                  <FormFieldLabel>Kind</FormFieldLabel>
                  <SegmentedControl
                    aria-label="Kind"
                    value={form.kind}
                    onChange={(kind) => setForm((f) => ({ ...f, kind }))}
                    options={kindOptions(base?.kind === 'referrer')}
                  />
                </FormFieldGroup>
              )}
              {!referrer && (
                <>
                  <FormFieldGroup>
                    <FormFieldLabel>Sector</FormFieldLabel>
                    <Dropdown
                      aria-label="Sector"
                      value={form.sector}
                      onChange={(v) => setForm((f) => ({ ...f, sector: v }))}
                      options={sectorOptions(meta.sectors, base)}
                    />
                  </FormFieldGroup>
                  <FormField label="Size" value={form.size} onChange={set('size')} />
                </>
              )}
              <FormField label="Location" value={form.location} onChange={set('location')} />
              <FormField label="Source" hint="How they came to us" value={form.source} onChange={set('source')} />
              <FormField label="Tags" hint="Separated by commas" value={form.tags} onChange={set('tags')} />
              {!referrer && <FormField label="Value (€)" type="number" min={0} value={form.value} onChange={set('value')} />}
              {isIntroduced(form.kind) && (
                <FormFieldGroup>
                  <FormFieldLabel>Introduced by</FormFieldLabel>
                  <Dropdown
                    aria-label="Introduced by"
                    value={form.introduced_by}
                    onChange={(v) => setForm((f) => ({ ...f, introduced_by: v }))}
                    options={introducerOptions(introducers, base)}
                  />
                </FormFieldGroup>
              )}
            </SheetSection>
            <SheetSection title="Contact" collapsible={false} layout="form">
              {referrer ? (
                <>
                  <FormField label="Email" type="email" value={form.person_email} onChange={set('person_email')} />
                  <FormField label="Phone" type="tel" value={form.person_phone} onChange={set('person_phone')} />
                  <FormField label="LinkedIn" value={form.person_linkedin} onChange={set('person_linkedin')} />
                </>
              ) : (
                <>
                  <FormField label="Website" value={form.website} onChange={set('website')} />
                  <FormField label="Phone" type="tel" value={form.phone} onChange={set('phone')} />
                </>
              )}
            </SheetSection>
            <SheetSection title="Owner" collapsible={false} layout="form">
              <FormFieldGroup>
                <FormFieldLabel>Handled by</FormFieldLabel>
                <Dropdown
                  aria-label="Handled by"
                  value={form.owner_email}
                  onChange={(v) => setForm((f) => ({ ...f, owner_email: v }))}
                  options={handledByOptions(meta.owners, base)}
                />
              </FormFieldGroup>
            </SheetSection>
          </form>
        </ModalBody>
        <ModalFooter>
          {base && onDeleted && <ConfirmDelete what={base.kind === 'referrer' ? 'person' : 'organisation'} onConfirm={() => void remove()} />}
          <span className="tn-custom-grow" />
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="default" type="submit" form="org-form" disabled={busy || picking}>Save</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
