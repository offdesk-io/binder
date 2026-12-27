import { RiAddLine } from '@remixicon/react'
import { Button } from '@tiagopedras/tenon/react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { Rows } from '@/components/ui/rows'
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { api } from '../../api/endpoints'
import type { Contact, Org, Step } from '../../api/types'
import { StepEntry } from '../../components/StepEntry'
import { saveErrorText } from '../../lib/forms'
import { timeSpan } from '../../lib/format'
import { Section } from './Section'

interface Props {
  org: Org
  contacts?: Contact[]
  /** Opens the form on a new next step. */
  onAdd: () => void
  /** Opens the form on this step. */
  onEdit: (step: Step) => void
  /** After a tick, so the record and the timeline are loaded again. The record's next step may have moved. */
  onChanged: () => void
}

/** The record's next steps, the next one first, above the Timeline. A tick logs a step into the history and the next
 * one comes up; Drop deletes a step after a second click, Edit opens it in the form and Add opens the form on a new one. */
export function NextStepsSection({ org, contacts = [], onAdd, onEdit, onChanged }: Props) {
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const names = new Map(contacts.map((c) => [c.id, c.name]))

  async function tick(s: Step) {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await api.stepDone(s.id, { updated_at: s.updated_at })
    } catch (e) {
      // A 409 means the step changed since the record loaded: the reload shows it as it is now.
      if (!(e instanceof ApiError && e.status === 409)) setError(saveErrorText(e))
    } finally {
      setBusy(false)
      onChanged()
    }
  }

  async function drop(s: Step) {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await api.deleteStep(s.id)
    } catch (e) {
      // A step already gone (404) needs no message: the reload shows the list as it is now.
      if (!(e instanceof ApiError && e.status === 404)) setError(saveErrorText(e))
    } finally {
      setBusy(false)
      onChanged()
    }
  }

  return (
    <Section id="next-steps" title="Next steps" action={<Button size="sm" variant="secondary" onClick={onAdd} aria-label="Add next step"><RiAddLine data-icon="inline-start" />Add</Button>}>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {org.steps.length === 0 ? (
        <EmptyNote variant="boxed">No next steps.</EmptyNote>
      ) : (
        <Rows as="ol" aria-label="Next steps">
          {org.steps.map((s, n) => (
            <li key={s.id}>
              <StepEntry
                kind="next"
                type={s.type}
                channel={s.channel}
                at={s.due}
                time={s.start_time ? timeSpan(s.start_time, s.duration_minutes) : undefined}
                meta={n === 0 ? 'Next' : 'Planned'}
                people={s.contact_ids.map((id) => names.get(id)).filter((x): x is string => !!x)}
                text={s.text || <span className="text-muted-foreground">No words yet</span>}
                onDone={() => void tick(s)}
                doneDisabled={busy || !s.text.trim()}
                doneLabel={`Mark done: ${s.text || 'step'}`}
                onEdit={() => onEdit(s)}
                editLabel={`Edit step: ${s.text || 'step'}`}
                onDrop={() => void drop(s)}
                dropLabel={s.text || 'step'}
              />
            </li>
          ))}
        </Rows>
      )}
    </Section>
  )
}
