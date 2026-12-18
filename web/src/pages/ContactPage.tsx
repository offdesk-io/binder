import { Alert, Button, Column, ColumnEmpty, LinkButton, Tag, ToggleChip } from '@tiagopedras/tenon'
import { Fragment, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Contact, Step } from '../api/types'
import { ContactForm } from '../components/ContactForm'
import { Loading } from '../components/Loading'
import { StepModal } from '../components/StepModal'
import { SuggestedMessage } from '../components/SuggestedMessage'
import { ResearchSection } from '../components/ResearchSection'
import { Star } from '../components/Star'
import { StepEntry } from '../components/StepEntry'
import { useSession } from '../app/session'
import { relationshipTone } from '../lib/colour'
import { channelLabel, clock, label, languageLabel, safeHref, timeSpan } from '../lib/format'
import { saveErrorText } from '../lib/forms'
import { ownerName } from '../lib/owners'
import { useApi } from '../lib/useApi'

export function ContactPage() {
  const id = Number(useParams().id)
  const valid = Number.isInteger(id) && id > 0
  const contact = useApi(() => (valid ? api.contact(id) : Promise.reject(new Error('Person not found'))), [id])
  if (contact.error) return <Alert tone="error" title="Could not open this person">{contact.error.message}</Alert>
  if (!contact.data) return <Loading />
  return <ContactView key={contact.data.id} c={contact.data} setContact={contact.setData} />
}

/** What they prefer, as one line: the channel, then the language, either of them or neither. */
function prefers(c: Contact): string | null {
  return [c.preferred_channel && channelLabel(c.preferred_channel), c.preferred_language && languageLabel(c.preferred_language)]
    .filter(Boolean).join(', ') || null
}

function ContactView({ c, setContact }: { c: Contact; setContact: (c: Contact) => void }) {
  const navigate = useNavigate()
  const { meta } = useSession()
  const history = useApi(() => api.contactInteractions(c.id), [c.id])
  const people = useApi(() => api.contacts(c.org_id), [c.org_id])
  const suggestions = useApi(() => api.orgSuggestions(c.org_id), [c.org_id])
  const messages = suggestions.data?.filter((m) => m.contact_id === c.id)
  const org = useApi(() => api.orgBySlug(c.org_slug), [c.org_slug])
  const [ticking, setTicking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [logging, setLogging] = useState(false)
  const [starring, setStarring] = useState(false)
  const [notice, setNotice] = useState<string>()

  /** The Key connector toggle saves the star on its own. A stale save shows their version. */
  async function toggleConnector() {
    if (starring) return
    setStarring(true)
    setNotice(undefined)
    try {
      setContact(await api.patchContact(c.id, { connector: !c.connector, updated_at: c.updated_at }))
    } catch (e) {
      setNotice(saveErrorText(e))
      if (e instanceof ApiError && e.status === 409 && e.current) setContact(e.current as Contact)
    } finally {
      setStarring(false)
    }
  }

  /** The organisation's open steps that name this person. */
  const planned = (org.data?.steps ?? []).filter((s) => s.contact_ids.includes(c.id))

  /** A tick logs the step with this person on it, so the planned list and what was logged both load again. A 409
   * means the step changed since it was listed, and the reload shows it. */
  async function tick(s: Step) {
    if (ticking) return
    setTicking(true)
    setNotice(undefined)
    try {
      await api.stepDone(s.id, { updated_at: s.updated_at })
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) setNotice(saveErrorText(e))
    } finally {
      setTicking(false)
      org.reload()
      history.reload()
    }
  }

  const linkedin = safeHref(c.linkedin_url)
  const names = new Map((people.data ?? []).map((p) => [p.id, p.name]))
  const details: [string, ReactNode][] = (
    [
      ['Email', c.email && <a href={`mailto:${c.email}`}>{c.email}</a>],
      ['Phone', c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>],
      ['LinkedIn', c.linkedin_url && (linkedin ? <a href={linkedin} target="_blank" rel="noreferrer">Profile</a> : c.linkedin_url)],
      ['Prefers', prefers(c)],
      ['Relationship', c.relationship && <Tag tone={relationshipTone(c.relationship)}>{label(c.relationship)}</Tag>],
      ['Talk to', c.is_primary && 'Yes, the one to talk to'],
      ['Postal address', c.postal_address && <span className="tn-custom-address">{c.postal_address}</span>],
    ] as [string, ReactNode][]
  ).filter(([, v]) => v)

  return (
    <div className="tn-stack">
      <header className="tn-stack">
        <div className="tn-toolbar">
          <div className="tn-cluster tn-custom-title">
            {(c.connector || c.is_referrer) && <Star />}
            <h1 className="tenon-heading-3">{c.name}</h1>
          </div>
          <div className="tn-cluster">
            {/* A referrer's own person is a key person already: there is nothing to toggle. */}
            {!c.is_referrer && (
              <ToggleChip pressed={c.connector} disabled={starring} onClick={() => void toggleConnector()}>Key connector</ToggleChip>
            )}
            <Button variant="primary" size="sm" onClick={() => setLogging(true)}>Add</Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            {meta.ai && <LinkButton variant="ghost" size="sm" href="#research">Research</LinkButton>}
            {c.phone && <LinkButton variant="ghost" size="sm" href={`tel:${c.phone}`}>Call</LinkButton>}
            {c.email && <LinkButton variant="ghost" size="sm" href={`mailto:${c.email}`}>Email</LinkButton>}
          </div>
        </div>
        <p className="tenon-caption tn-custom-faint">
          {c.role && `${c.role} at `}
          <Link to={`/o/${c.org_slug}`}>{c.org_name}</Link>
        </p>
        {notice && <Alert tone="error">{notice}</Alert>}
      </header>

      <div className="tn-grid tn-custom-split">
        <div className="tn-col-8 tn-stack">
          {suggestions.error ? (
            <Alert tone="error">{suggestions.error.message}</Alert>
          ) : messages && messages.length > 0 && (
            <Column titleAs="h2" title="Suggested messages" count={messages.length}>
              <ul className="tn-custom-rows" aria-label="Suggested messages">
                {messages.map((m) => (
                  <li key={m.id}><SuggestedMessage message={m} onChanged={() => { suggestions.reload(); history.reload() }} /></li>
                ))}
              </ul>
            </Column>
          )}
          {planned.length > 0 && (
            <Column titleAs="h2" title={`Planned with ${c.name}`}>
              <ol className="tn-custom-rows" aria-label="Planned steps">
                {planned.map((s) => (
                  <li key={s.id}>
                    <StepEntry
                      kind="next" type={s.type} at={s.due}
                      time={s.start_time ? timeSpan(s.start_time, s.duration_minutes) : undefined}
                      meta="Planned"
                      people={s.contact_ids.filter((p) => p !== c.id).map((p) => names.get(p)).filter((n): n is string => !!n)}
                      text={s.text || <span className="tn-custom-faint">No words yet</span>}
                      onDone={() => void tick(s)}
                      doneDisabled={ticking || !s.text.trim()}
                      doneLabel={`Mark done: ${s.text || 'step'}`}
                    />
                  </li>
                ))}
              </ol>
            </Column>
          )}
          <Column titleAs="h2" title={`With ${c.name}`}>
            {history.error ? (
              <Alert tone="error">{history.error.message}</Alert>
            ) : !history.data ? (
              <Loading />
            ) : history.data.length === 0 ? (
              <ColumnEmpty boxed>Nothing logged with {c.name} yet.</ColumnEmpty>
            ) : (
              <ol className="tn-custom-rows">
                {history.data.map((i) => (
                  <li key={i.id}>
                    <StepEntry
                      kind="past" type={i.type} at={i.happened_at} time={clock(i.happened_at)}
                      meta={ownerName(meta.owners, i.author_email)} text={i.summary}
                      next={i.next_step ? { text: i.next_step, due: i.next_step_due } : undefined}
                      people={i.contact_ids.filter((p) => p !== c.id).map((p) => names.get(p)).filter((n): n is string => !!n)}
                    />
                  </li>
                ))}
              </ol>
            )}
          </Column>
          <ResearchSection subject={{ kind: 'contact', id: c.id }} orgId={c.org_id} people={people} />
        </div>
        <div className="tn-col-4 tn-stack">
          <Column titleAs="h2" title="Details">
            <dl className="tn-custom-facts">
              {details.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
            </dl>
            {c.notes && <p className="tenon-body tn-custom-body">{c.notes}</p>}
          </Column>
        </div>
      </div>

      <ContactForm
        open={editing}
        orgId={c.org_id}
        contact={c}
        onClose={() => setEditing(false)}
        onSaved={(saved) => {
          setEditing(false)
          setContact(saved)
          people.reload()
        }}
        onDeleted={() => navigate(`/o/${c.org_slug}`)}
      />
      <StepModal
        kind="past"
        open={logging}
        orgId={c.org_id}
        contacts={people.data}
        preselect={[c.id]}
        onClose={() => setLogging(false)}
        onSaved={() => {
          setLogging(false)
          history.reload()
        }}
      />
    </div>
  )
}
