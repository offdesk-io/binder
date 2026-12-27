import { Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FormField, FormFieldGroup, FormFieldLabel } from '@/components/ui/form-field'
import { Button } from '@tiagopedras/tenon/react'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useEffect, useState, type ChangeEvent } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Contact, ContactFields } from '../api/types'
import { useSession } from '../app/session'
import { channelLabel, label, languageLabel } from '../lib/format'
import { changed, orNull, saveErrorText, text } from '../lib/forms'
import { ConfirmDelete } from './ConfirmDelete'

export interface ContactFormState {
  name: string
  role: string
  email: string
  phone: string
  linkedin_url: string
  notes: string
  is_primary: boolean
  relationship: string
  preferred_channel: string
  preferred_language: string
  /** Not on the form: the Key connector toggle saves it on its own. Carried so a new person starts unstarred. */
  connector: boolean
  postal_address: string
}

export function contactForm(c?: Contact): ContactFormState {
  return {
    name: text(c?.name),
    role: text(c?.role),
    email: text(c?.email),
    phone: text(c?.phone),
    linkedin_url: text(c?.linkedin_url),
    notes: text(c?.notes),
    is_primary: c?.is_primary ?? false,
    relationship: text(c?.relationship),
    preferred_channel: text(c?.preferred_channel),
    preferred_language: text(c?.preferred_language),
    connector: c?.connector ?? false,
    postal_address: text(c?.postal_address),
  }
}

export function contactBody(f: ContactFormState): ContactFields {
  return {
    name: f.name.trim(),
    role: orNull(f.role),
    email: orNull(f.email),
    phone: orNull(f.phone),
    linkedin_url: orNull(f.linkedin_url),
    notes: orNull(f.notes),
    is_primary: f.is_primary,
    relationship: f.relationship || null,
    preferred_channel: f.preferred_channel || null,
    preferred_language: f.preferred_language || null,
    connector: f.connector,
    postal_address: orNull(f.postal_address),
  }
}

interface Props {
  open: boolean
  orgId: number
  /** Left out to add a new person. */
  contact?: Contact
  onClose: () => void
  onSaved: (c: Contact) => void
  onDeleted?: () => void
}

export function ContactForm({ open, orgId, contact, onClose, onSaved, onDeleted }: Props) {
  const { meta } = useSession()
  const [base, setBase] = useState(contact)
  const [form, setForm] = useState(() => contactForm(contact))
  const [error, setError] = useState<string>()
  const [nameError, setNameError] = useState<string>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setBase(contact)
    setForm(contactForm(contact))
    setError(undefined)
    setNameError(undefined)
  }, [open, contact])

  const set = (k: keyof ContactFormState) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save() {
    if (busy) return
    if (form.name.trim() === '') {
      setNameError('Name is required')
      return
    }
    setNameError(undefined)
    setBusy(true)
    setError(undefined)
    try {
      const body = contactBody(form)
      let saved: Contact
      if (base) {
        const diff = changed<ContactFields>(base, body)
        saved = Object.keys(diff).length === 0
          ? base
          : await api.patchContact(base.id, { ...diff, updated_at: base.updated_at })
      } else {
        saved = await api.createContact(orgId, body)
      }
      onSaved(saved)
    } catch (e) {
      setError(saveErrorText(e))
      if (e instanceof ApiError && e.status === 409 && e.current) {
        const current = e.current as Contact
        setBase(current)
        setForm(contactForm(current))
      }
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!base || busy) return
    setBusy(true)
    try {
      await api.deleteContact(base.id)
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
        <ModalHeader title={base ? `Edit ${base.name}` : 'Add a person'} />
        <ModalBody>
          <form id="contact-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <FormField label="Name" required error={nameError} value={form.name} onChange={set('name')} autoFocus />
            <FormField label="Role" value={form.role} onChange={set('role')} />
            <FormField label="Email" type="email" value={form.email} onChange={set('email')} />
            <FormField label="Phone" type="tel" value={form.phone} onChange={set('phone')} />
            <FormField label="LinkedIn" type="url" value={form.linkedin_url} onChange={set('linkedin_url')} />
            <FormField label="Preferred channel" select value={form.preferred_channel}
              onChange={(e) => setForm((f) => ({ ...f, preferred_channel: e.target.value }))}>
              <option value="">Not sure</option>
              {meta.channels.map((c) => <option key={c} value={c}>{channelLabel(c)}</option>)}
            </FormField>
            <FormField label="Preferred language" select value={form.preferred_language}
              onChange={(e) => setForm((f) => ({ ...f, preferred_language: e.target.value }))}>
              <option value="">Not sure</option>
              {meta.languages.map((l) => <option key={l} value={l}>{languageLabel(l)}</option>)}
            </FormField>
            <FormFieldGroup>
              <FormFieldLabel>Relationship</FormFieldLabel>
              <SegmentedControl
                aria-label="Relationship"
                value={form.relationship}
                onChange={(relationship) => setForm((f) => ({ ...f, relationship }))}
                options={[{ value: '', label: 'Not sure' }, ...meta.relationships.map((r) => ({ value: r, label: label(r) }))]}
              />
            </FormFieldGroup>
            <FormFieldGroup>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="contact-primary"
                  checked={form.is_primary}
                  onCheckedChange={(checked) => setForm((f) => ({ ...f, is_primary: checked }))}
                />
                <FormFieldLabel as="label" htmlFor="contact-primary">Who to talk to</FormFieldLabel>
              </div>
            </FormFieldGroup>
            <FormField label="Postal address" multiline rows={3} maxLength={1000} value={form.postal_address}
              onChange={set('postal_address')} hint="For the year-end thanks" />
            <FormField label="Notes" multiline rows={3} value={form.notes} onChange={set('notes')} />
          </form>
        </ModalBody>
        <ModalFooter>
          {base && onDeleted && <ConfirmDelete what="person" onConfirm={() => void remove()} />}
          <span className="flex-1" />
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="default" type="submit" form="contact-form" disabled={busy}>Save</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
