import { Alert, Button, Field } from '@tiagopedras/tenon'
import { useState, type FormEvent } from 'react'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { Org, Step } from '../../api/types'
import { useSession } from '../../app/session'
import { ColourTag, DueDate } from '../../components/ColourTag'
import { ConfirmDelete } from '../../components/ConfirmDelete'
import { typeColour } from '../../lib/colour'
import { changed, saveErrorText } from '../../lib/forms'
import { label, timeSpan } from '../../lib/format'

interface StepFormState {
  type: string
  text: string
  due: string
  time: string
  minutes: string
}

const DEFAULT_MINUTES = '60'

const stepForm = (s: Step | undefined, type: string): StepFormState =>
  ({ type: s?.type ?? type, text: s?.text ?? '', due: s?.due ?? '', time: s?.start_time ?? '',
     minutes: String(s?.duration_minutes ?? DEFAULT_MINUTES) })

/** Only a meeting carries a time and a length. */
const stepBody = (f: StepFormState) => {
  const timed = f.type === 'meeting' && f.time !== ''
  return { type: f.type, text: f.text.trim(), due: f.due || null, start_time: timed ? f.time : null,
           duration_minutes: timed ? Number(f.minutes) || null : null }
}

/** Adds a planned step, or changes or deletes one (`step`). Gives the form back to the list once saved. On a 409 it
 * loads the step as it is now. */
function StepForm({ orgId, step, onDone, onCancel }: { orgId: number; step?: Step; onDone: () => void; onCancel: () => void }) {
  const { meta } = useSession()
  const [base, setBase] = useState(step)
  const [form, setForm] = useState(() => stepForm(step, 'note'))
  const [error, setError] = useState<string>()
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!form.text.trim()) return setMissing(true)
    setMissing(false)
    setBusy(true)
    setError(undefined)
    try {
      if (base) {
        const diff = changed(stepBody(stepForm(base, 'note')), stepBody(form))
        if (Object.keys(diff).length > 0) await api.patchStep(base.id, { ...diff, updated_at: base.updated_at })
      } else {
        const { start_time, duration_minutes, ...body } = stepBody(form)
        await api.addStep(orgId, start_time ? { ...body, start_time, duration_minutes } : body)
      }
      onDone()
    } catch (err) {
      setError(saveErrorText(err))
      if (err instanceof ApiError && err.status === 409 && err.current) {
        const current = err.current as Step
        setBase(current)
        setForm(stepForm(current, 'note'))
      }
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!base || busy) return
    setBusy(true)
    setError(undefined)
    try {
      await api.deleteStep(base.id)
      onDone()
    } catch (err) {
      setError(saveErrorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="tn-stack tn-custom-step-form" noValidate onSubmit={(e) => void save(e)} aria-label={base ? 'Edit step' : 'Add a step'}>
      {error && <Alert tone="error">{error}</Alert>}
      <Field label={base ? 'Step' : 'New step'} required autoFocus value={form.text} error={missing ? 'Say what is to be done.' : undefined}
        onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))} />
      <div className="tn-custom-step-fields">
        <Field label="Type" select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
          {meta.interaction_types.map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </Field>
        <Field label="Due" type="date" value={form.due} onChange={(e) => setForm((f) => ({ ...f, due: e.target.value }))} />
      </div>
      {form.type === 'meeting' && (
        <div className="tn-custom-step-fields">
          <Field label="Time" type="time" value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} />
          <Field label="Length (minutes)" type="number" min={1} max={1440} step={5} value={form.minutes}
            onChange={(e) => setForm((f) => ({ ...f, minutes: e.target.value }))} />
        </div>
      )}
      <div className="tn-cluster">
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{base ? 'Save' : 'Add'}</Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
        {base && <><span className="tn-custom-grow" /><ConfirmDelete what="step" onConfirm={() => void remove()} /></>}
      </div>
    </form>
  )
}

/** The record's planned steps, the next one first, above the log in the Timeline. A tick logs a step into the
 * history and the next one comes up; Edit changes or deletes one, and Plan a step adds one. After any change the record
 * and the timeline are loaded again (`onChanged`), since the record's next step may have moved. */
export function PlannedSteps({ org, onChanged }: { org: Org; onChanged: () => void }) {
  const [editing, setEditing] = useState<'new' | number>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  async function run(send: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await send()
    } catch (e) {
      // A 409 means the step changed since the record loaded: the reload shows it as it is now.
      if (!(e instanceof ApiError && e.status === 409)) setError(saveErrorText(e))
    } finally {
      setBusy(false)
      onChanged()
    }
  }

  const done = () => {
    setEditing(undefined)
    onChanged()
  }

  return (
    <div className="tn-stack tn-custom-planned">
      {error && <Alert tone="error">{error}</Alert>}
      {org.steps.length > 0 && (
        <ol className="tn-custom-rows" aria-label="Planned steps">
          {org.steps.map((s, n) => (
            <li key={s.id} className="tn-custom-step">
              {editing === s.id ? (
                <StepForm orgId={org.id} step={s} onDone={done} onCancel={() => setEditing(undefined)} />
              ) : (
                <div className="tn-custom-step-row">
                  <input type="checkbox" className="tn-custom-event-check" checked={false} disabled={busy || !s.text.trim()}
                    aria-label={`Mark done: ${s.text || 'step'}`} onChange={() => void run(() => api.stepDone(s.id, { updated_at: s.updated_at }))} />
                  <div className="tn-custom-entry">
                    <div className="tn-cluster">
                      <ColourTag colour={typeColour(s.type)}>{label(s.type)}</ColourTag>
                      {s.due && <DueDate due={s.due} />}
                      {s.start_time && <span className="tenon-caption">{timeSpan(s.start_time, s.duration_minutes)}</span>}
                      <span className="tenon-caption tn-custom-entry-meta">{n === 0 ? 'Next' : 'Planned'}</span>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(s.id)} aria-label={`Edit step: ${s.text || 'step'}`}>Edit</Button>
                    </div>
                    <p className="tenon-body tn-custom-body">{s.text || <span className="tn-custom-faint">No words yet</span>}</p>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {editing === 'new' ? (
        <StepForm orgId={org.id} onDone={done} onCancel={() => setEditing(undefined)} />
      ) : (
        <div className="tn-cluster">
          <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>Plan a step</Button>
        </div>
      )}
    </div>
  )
}
