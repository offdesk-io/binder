import { Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FormField, FormFieldGroup, FormFieldLabel } from '@/components/ui/form-field'
import { ToggleChip } from '@/components/ui/toggle-chip'
import { Button } from '@tiagopedras/tenon/react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Contact, Interaction, InteractionFields, Step, Summary } from '../api/types'
import { useSession } from '../app/session'
import { typeColour } from '../lib/colour'
import { channelLabel, fromLocalInput, label, toLocalInput } from '../lib/format'
import { ColourDot } from './ColourTag'
import { changed, orNull, saveErrorText, text } from '../lib/forms'
import { ConfirmDelete } from './ConfirmDelete'

/** What the form needs from an interaction. A timeline item has all of it. */
export type Loggable = Pick<
  Interaction,
  'id' | 'updated_at' | 'type' | 'channel' | 'summary' | 'happened_at' | 'next_step' | 'next_step_due' | 'contact_ids'
>

export interface LogFormState {
  type: string
  /** How it happens, or ''. On a new item it counts only once `byHand`: until then the form pre-fills it. */
  channel: string
  /** The person has picked or cleared How themselves. */
  byHand?: boolean
  date: string
  time: string
  contact_ids: number[]
  /** What happened (past step) or what is next (next step). */
  summary: string
  next_step: string
  next_step_due: string
}

export type StepKind = 'next' | 'past'

export function logForm(i?: Loggable, preselect: number[] = [], now: Date = new Date(), type = 'call'): LogFormState {
  const when = toLocalInput(i?.happened_at ?? now.toISOString())
  return {
    type: i?.type ?? type,
    channel: text(i?.channel),
    date: when.slice(0, 10),
    time: when.slice(11, 16),
    contact_ids: i?.contact_ids ?? preselect,
    summary: text(i?.summary),
    next_step: text(i?.next_step),
    next_step_due: text(i?.next_step_due),
  }
}

/** A new next step: no date or time until one is given. */
export function nextForm(s?: Step, preselect: number[] = [], type = 'call'): LogFormState {
  return {
    type: s?.type ?? type,
    channel: text(s?.channel),
    date: text(s?.due),
    time: text(s?.start_time),
    contact_ids: s?.contact_ids ?? preselect,
    summary: text(s?.text),
    next_step: '',
    next_step_due: '',
  }
}

/** The form has minutes only; an untouched time keeps the stored one exactly. */
export function logBody(f: LogFormState, base?: Loggable): InteractionFields {
  const sameTime = base && `${f.date}T${f.time}` === toLocalInput(base.happened_at)
  return {
    type: f.type,
    channel: f.channel || null,
    summary: f.summary.trim(),
    happened_at: sameTime ? base.happened_at : fromLocalInput(`${f.date}T${f.time}`),
    contact_ids: sorted(f.contact_ids),
    next_step: orNull(f.next_step),
    next_step_due: f.next_step_due || null,
  }
}

/** What a next step sends. The length is left to the API, which gives a timed step 30 minutes. */
export function stepBody(f: LogFormState) {
  return {
    type: f.type,
    channel: f.channel || null,
    text: f.summary.trim(),
    due: f.date || null,
    start_time: f.time || null,
    contact_ids: sorted(f.contact_ids),
  }
}

/** What How shows, and what is saved. An item being edited keeps what it has, a blank included, and loses it only to a
 * type that does not take it. A new one keeps a choice made by hand (a cleared one too) while the type takes it, and
 * is otherwise pre-filled: with the type's only channel, or the first ticked person's preferred one when it fits. */
export function howOf(f: LogFormState, allowed: string[], editing: boolean, contacts: Contact[]): string {
  const fits = allowed.includes(f.channel)
  if (editing) return fits ? f.channel : ''
  if (f.byHand && (fits || !f.channel)) return f.channel
  if (allowed.length === 1) return allowed[0]
  const preferred = contacts.find((c) => c.id === f.contact_ids[0])?.preferred_channel
  return preferred && allowed.includes(preferred) ? preferred : ''
}

const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b)

/** The form after a summary: the summary's values where it has them, the form's where it does not.
 * People not in `known` (when it is known), types the API does not have and a channel the new type does not take are dropped. */
export function fromSummary(f: LogFormState, s: Summary, types: string[], known: Set<number> | undefined, channels: Record<string, string[]> = {}): LogFormState {
  const when = s.happened_at ? toLocalInput(s.happened_at) : ''
  const type = types.includes(s.type) ? s.type : f.type
  const fits = (channels[type] ?? []).includes(f.channel)
  return {
    type,
    channel: fits ? f.channel : '',
    byHand: f.byHand && (fits || !f.channel),
    date: when.slice(0, 10) || f.date,
    time: when.slice(11, 16) || f.time,
    contact_ids: known ? s.contact_ids.filter((id) => known.has(id)) : s.contact_ids,
    summary: s.summary || f.summary,
    next_step: s.next_step ?? f.next_step,
    next_step_due: s.next_step_due ?? f.next_step_due,
  }
}

interface Props {
  open: boolean
  orgId: number
  /** Undefined while the list is still loading: nobody is dropped until it is known. */
  contacts: Contact[] | undefined
  /** The kind a new step starts as, from whoever opened the form. Editing fixes the kind to the item's own. */
  kind: StepKind
  /** A past step to edit. Left out to add something new. */
  initial?: Loggable
  /** A next step to edit. */
  initialStep?: Step
  /** People ticked on a new step, such as the contact whose page it was opened from. */
  preselect?: number[]
  /** A line under the title, such as the organisation when the page does not say which one it is. */
  subtitle?: ReactNode
  onClose: () => void
  onSaved: () => void
}

type Problems = { date?: string; time?: string; summary?: string }

/** Paste and summarise stays written and tested at the function level, but its button is not drawn for now. */
const SHOW_SUMMARISE = false

/** One form for a next step (planned) and a past step (logged): the same fields in the same order. */
export function StepModal({ open, orgId, contacts, kind: startKind, initial, initialStep, preselect, subtitle, onClose, onSaved }: Props) {
  const { meta } = useSession()
  const first = meta.interaction_types[0]
  const people = contacts ?? []
  const [base, setBase] = useState(initial)
  const [baseStep, setBaseStep] = useState(initialStep)
  const editing = !!(base || baseStep)
  const [kind, setKind] = useState<StepKind>(initial ? 'past' : initialStep ? 'next' : startKind)
  const [form, setForm] = useState(() => (kind === 'next' ? nextForm(initialStep, preselect, first) : logForm(initial, preselect, new Date(), first)))
  // What a new past step starts with: today and now. A new next step starts with neither.
  const defaults = useRef(logForm(undefined, [], new Date(), first))
  const [error, setError] = useState<string>()
  const [fieldErrors, setFieldErrors] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [paste, setPaste] = useState('')
  const [summarising, setSummarising] = useState(false)
  const [filled, setFilled] = useState(false)
  // Bumped on each open or close and on each summarise: an answer from an earlier one is dropped.
  const generation = useRef(0)

  useEffect(() => {
    generation.current++
    setSummarising(false)
  }, [open])

  // Reset on open. `preselect` is left out on purpose: callers pass a new array each render.
  useEffect(() => {
    if (!open) return
    const k: StepKind = initial ? 'past' : initialStep ? 'next' : startKind
    const now = new Date()
    defaults.current = logForm(undefined, [], now, first)
    setBase(initial)
    setBaseStep(initialStep)
    setKind(k)
    setForm(k === 'next' ? nextForm(initialStep, preselect, first) : logForm(initial, preselect, now, first))
    setError(undefined)
    setFieldErrors({})
    setPasting(false)
    setPaste('')
    setFilled(false)
  }, [open, initial, initialStep, startKind, first])

  const set = (k: 'date' | 'time' | 'summary') =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  /** Changing the kind keeps what was typed. Today and now, which only a past step starts with, come and go with it
   * unless they were changed. */
  function switchKind(next: StepKind) {
    if (next === kind) return
    const d = defaults.current
    setKind(next)
    setFieldErrors({})
    setForm((f) =>
      next === 'next'
        ? { ...f, type: f.type === 'note' ? 'message' : f.type, date: f.date === d.date ? '' : f.date, time: f.time === d.time ? '' : f.time }
        : { ...f, date: f.date || d.date, time: f.time || d.time },
    )
  }

  const toggle = (id: number) =>
    setForm((f) => ({
      ...f,
      contact_ids: f.contact_ids.includes(id) ? f.contact_ids.filter((c) => c !== id) : [...f.contact_ids, id],
    }))

  const channels = meta.step_channels[form.type] ?? []
  const channel = howOf(form, channels, editing, people)

  async function summarise() {
    if (summarising || !paste.trim()) return
    const mine = ++generation.current
    setSummarising(true)
    setError(undefined)
    try {
      const s = await api.summarise(orgId, paste)
      if (mine !== generation.current) return
      const known = contacts ? new Set(contacts.map((c) => c.id)) : undefined
      setForm((f) => fromSummary(f, s, meta.interaction_types, known, meta.step_channels))
      setPasting(false)
      setPaste('')
      setFilled(true)
    } catch (e) {
      if (mine === generation.current) setError(saveErrorText(e))
    } finally {
      if (mine === generation.current) setSummarising(false)
    }
  }

  async function save() {
    if (busy) return
    const problems: Problems = {}
    if (!form.summary.trim()) problems.summary = kind === 'past' ? 'Say what happened.' : 'Say what is next.'
    if (kind === 'past') {
      if (!form.date || Number.isNaN(new Date(`${form.date}T00:00`).getTime())) problems.date = 'Say when it happened.'
      else if (!form.time) problems.time = 'Say what time it happened.'
    } else if (form.time && !form.date) {
      problems.time = 'A time needs a date.'
    }
    setFieldErrors(problems)
    if (problems.summary || problems.date || problems.time) return
    // A person deleted since the step was written has no chip to untick, so drop them now,
    // against the list as it stands. While it is still loading, keep everyone.
    const known = contacts && new Set(contacts.map((c) => c.id))
    const keep = (ids: number[]) => (known ? ids.filter((id) => known.has(id)) : ids)
    setBusy(true)
    setError(undefined)
    try {
      if (kind === 'past') {
        const body = logBody({ ...form, channel }, base)
        body.contact_ids = keep(body.contact_ids)
        if (base) {
          const diff = changed<InteractionFields>({ ...base, contact_ids: sorted(base.contact_ids) }, body)
          if (Object.keys(diff).length > 0) await api.patchInteraction(base.id, { ...diff, updated_at: base.updated_at })
        } else {
          await api.createInteraction(orgId, body)
        }
      } else {
        const body = { ...stepBody({ ...form, channel }), contact_ids: keep(sorted(form.contact_ids)) }
        if (baseStep) {
          const diff = changed(stepBody(nextForm(baseStep)), body)
          if (Object.keys(diff).length > 0) await api.patchStep(baseStep.id, { ...diff, updated_at: baseStep.updated_at })
        } else {
          await api.addStep(orgId, body)
        }
      }
      onSaved()
    } catch (e) {
      setError(saveErrorText(e))
      if (e instanceof ApiError && e.status === 409 && e.current) {
        if (kind === 'past') {
          const current = e.current as Interaction
          setBase(current)
          setForm(logForm(current))
        } else {
          const current = e.current as Step
          setBaseStep(current)
          setForm(nextForm(current))
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!editing || busy) return
    setBusy(true)
    try {
      if (kind === 'past' && base) await api.deleteInteraction(base.id)
      else if (baseStep) await api.deleteStep(baseStep.id)
      onSaved()
    } catch (e) {
      setError(saveErrorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <ModalContent size="md" onSubmitKey={() => void save()}>
        <ModalHeader title={editing ? (kind === 'next' ? 'Edit next step' : 'Edit past step') : 'Add'} subtitle={subtitle} />
        <ModalBody>
          <form id="step-form" className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            {!editing && (
              <SegmentedControl
                aria-label="Kind of step"
                value={kind}
                onChange={(k) => switchKind(k as StepKind)}
                options={[{ value: 'next', label: 'Next step' }, { value: 'past', label: 'Past step' }]}
              />
            )}
            {SHOW_SUMMARISE && kind === 'past' && !base && meta.ai && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <ToggleChip pressed={pasting} onClick={() => setPasting((p) => !p)}>Paste and summarise</ToggleChip>
                </div>
                {pasting && (
                  <div className="flex flex-col items-start gap-2 [&>:first-child]:self-stretch">
                    <FormField
                      label="Pasted text"
                      multiline
                      rows={6}
                      hint="An email, notes or a transcript. It is summarised into the fields below and not kept."
                      value={paste}
                      onChange={(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setPaste(e.target.value)}
                    />
                    <Button variant="outline" size="sm" disabled={summarising || !paste.trim()} onClick={() => void summarise()}>
                      {summarising ? 'Summarising…' : 'Summarise'}
                    </Button>
                  </div>
                )}
              </>
            )}
            {filled && <Alert variant="info"><AlertDescription>Filled in from the pasted text. Check it, then save.</AlertDescription></Alert>}
            <FormFieldGroup>
              <FormFieldLabel>Type</FormFieldLabel>
              <SegmentedControl
                aria-label="Type"
                // Five types do not fit a phone's width in one row.
                className="h-auto max-w-full flex-wrap [&>button]:h-[26px]"
                value={form.type}
                onChange={(type) => setForm((f) => ({ ...f, type }))}
                options={(kind === 'next' ? meta.step_types : meta.interaction_types).map((t) => ({ value: t, label: <><ColourDot colour={typeColour(t)} /> {label(t)}</> }))}
              />
            </FormFieldGroup>
            {channels.length > 0 && (
              <FormFieldGroup>
                <FormFieldLabel>How</FormFieldLabel>
                <SegmentedControl
                  aria-label="How"
                  value={channel}
                  onChange={(c) => setForm((f) => ({ ...f, channel: c, byHand: true }))}
                  onClear={() => setForm((f) => ({ ...f, channel: '', byHand: true }))}
                  options={channels.map((c) => ({ value: c, label: channelLabel(c) }))}
                />
              </FormFieldGroup>
            )}
            {people.length > 0 && (
              <FormFieldGroup>
                <FormFieldLabel>People</FormFieldLabel>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="People">
                  {people.map((c) => (
                    <ToggleChip key={c.id} pressed={form.contact_ids.includes(c.id)} onClick={() => toggle(c.id)}>
                      {c.name}
                    </ToggleChip>
                  ))}
                </div>
              </FormFieldGroup>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2">
              <FormField label="Date" type="date" required={kind === 'past'} error={fieldErrors.date} value={form.date} onChange={set('date')} />
              <FormField label="Time" type="time" error={fieldErrors.time} value={form.time} onChange={set('time')} />
            </div>
            <FormField
              label={kind === 'past' ? 'What happened' : "What's next"}
              multiline
              rows={4}
              required
              error={fieldErrors.summary}
              value={form.summary}
              onChange={set('summary')}
              autoFocus
            />
          </form>
        </ModalBody>
        <ModalFooter>
          {editing && <ConfirmDelete what={kind === 'next' ? 'step' : 'log'} onConfirm={() => void remove()} />}
          <span className="flex-1" />
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="default" type="submit" form="step-form" disabled={busy}>Save</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  )
}
