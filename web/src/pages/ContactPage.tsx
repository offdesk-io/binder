import { ToggleChip } from '@/components/ui/toggle-chip'
import { Card, CardAction, CardContent, CardCount, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Empty } from '@/components/ui/empty'
import { Fragment, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Contact } from '../api/types'
import { ContactForm } from '../components/ContactForm'
import { Loading } from '../components/Loading'
import { StepModal } from '../components/StepModal'
import { SuggestedMessage } from '../components/SuggestedMessage'
import { ResearchSection } from '../components/ResearchSection'
import { Star } from '../components/Star'
import { StepEntry } from '../components/StepEntry'
import { useSession } from '../app/session'
import { relationshipTone } from '../lib/colour'
import { channelLabel, clock, label, safeHref } from '../lib/format'
import { saveErrorText } from '../lib/forms'
import { ownerName } from '../lib/owners'
import { useApi } from '../lib/useApi'

export function ContactPage() {
  const id = Number(useParams().id)
  const valid = Number.isInteger(id) && id > 0
  const contact = useApi(() => (valid ? api.contact(id) : Promise.reject(new Error('Person not found'))), [id])
  if (contact.error) return <Alert variant="destructive"><AlertTitle>Could not open this person</AlertTitle><AlertDescription>{contact.error.message}</AlertDescription></Alert>
  if (!contact.data) return <Loading />
  return <ContactView key={contact.data.id} c={contact.data} setContact={contact.setData} />
}

function ContactView({ c, setContact }: { c: Contact; setContact: (c: Contact) => void }) {
  const navigate = useNavigate()
  const { meta } = useSession()
  const history = useApi(() => api.contactInteractions(c.id), [c.id])
  const people = useApi(() => api.contacts(c.org_id), [c.org_id])
  const suggestions = useApi(() => api.orgSuggestions(c.org_id), [c.org_id])
  const messages = suggestions.data?.filter((m) => m.contact_id === c.id)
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

  const linkedin = safeHref(c.linkedin_url)
  const names = new Map((people.data ?? []).map((p) => [p.id, p.name]))
  const details: [string, ReactNode][] = (
    [
      ['Email', c.email && <a href={`mailto:${c.email}`}>{c.email}</a>],
      ['Phone', c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>],
      ['LinkedIn', c.linkedin_url && (linkedin ? <a href={linkedin} target="_blank" rel="noreferrer">Profile</a> : c.linkedin_url)],
      ['Prefers', c.preferred_channel && channelLabel(c.preferred_channel)],
      ['Relationship', c.relationship && <Badge variant={relationshipTone(c.relationship)}>{label(c.relationship)}</Badge>],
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
            {meta.ai && <Button asChild variant="ghost" size="sm"><a href="#research">Research</a></Button>}
            {c.phone && <Button asChild variant="ghost" size="sm"><a href={`tel:${c.phone}`}>Call</a></Button>}
            {c.email && <Button asChild variant="ghost" size="sm"><a href={`mailto:${c.email}`}>Email</a></Button>}
          </div>
        </div>
        <p className="tenon-caption tn-custom-faint">
          {c.role && `${c.role} at `}
          <Link to={`/o/${c.org_slug}`}>{c.org_name}</Link>
        </p>
        {notice && <Alert variant="destructive"><AlertDescription>{notice}</AlertDescription></Alert>}
      </header>

      <div className="tn-grid tn-custom-split">
        <div className="tn-col-8 tn-stack">
          {suggestions.error ? (
            <Alert variant="destructive"><AlertDescription>{suggestions.error.message}</AlertDescription></Alert>
          ) : messages && messages.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Suggested messages</CardTitle>
                <CardAction><CardCount>{messages.length}</CardCount></CardAction>
              </CardHeader>
              <CardContent>
                <ul className="tn-custom-rows" aria-label="Suggested messages">
                  {messages.map((m) => (
                    <li key={m.id}><SuggestedMessage message={m} onChanged={() => { suggestions.reload(); history.reload() }} /></li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>{`With ${c.name}`}</CardTitle>
            </CardHeader>
            <CardContent>
              {history.error ? (
                <Alert variant="destructive"><AlertDescription>{history.error.message}</AlertDescription></Alert>
              ) : !history.data ? (
                <Loading />
              ) : history.data.length === 0 ? (
                <Empty variant="boxed">Nothing logged with {c.name} yet.</Empty>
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
            </CardContent>
          </Card>
          <ResearchSection subject={{ kind: 'contact', id: c.id }} orgId={c.org_id} people={people} />
        </div>
        <div className="tn-col-4 tn-stack">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="tn-custom-facts">
                {details.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
              </dl>
              {c.notes && <p className="tenon-body tn-custom-body">{c.notes}</p>}
            </CardContent>
          </Card>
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
