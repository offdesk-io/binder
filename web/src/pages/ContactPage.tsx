import { ToggleChip } from '@/components/ui/toggle-chip'
import { Panel, PanelAction, PanelContent, PanelCount, PanelHeader, PanelTitle } from '@/components/ui/panel'
import { Button, buttonVariants } from '@tiagopedras/tenon/react'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Facts } from '@/components/ui/facts'
import { Rows } from '@/components/ui/rows'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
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
import { CAPTION, CLUSTER, LINK, MAIN_COL, PAGE_TITLE, SIDE_COL, SPLIT, STACK, TOOLBAR } from '../lib/classes'
import { useApi } from '../lib/useApi'

export function ContactPage() {
  const id = Number(useParams().id)
  const valid = Number.isInteger(id) && id > 0
  const contact = useApi(() => (valid ? api.contact(id) : Promise.reject(new Error('Person not found'))), [id])
  if (contact.error) return <Alert variant="destructive"><AlertTitle>Could not open this person</AlertTitle><AlertDescription>{contact.error.message}</AlertDescription></Alert>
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
      ['Relationship', c.relationship && <ToneBadge variant={relationshipTone(c.relationship)}>{label(c.relationship)}</ToneBadge>],
      ['Talk to', c.is_primary && 'Yes, the one to talk to'],
      ['Postal address', c.postal_address && <span className="whitespace-pre-line">{c.postal_address}</span>],
    ] as [string, ReactNode][]
  ).filter(([, v]) => v)

  return (
    <div className={STACK}>
      <header className="flex flex-col gap-2">
        <div data-slot="page-toolbar" className={TOOLBAR}>
          <div className={`${CLUSTER} min-w-0 gap-1.5`}>
            {(c.connector || c.is_referrer) && <Star />}
            <h1 className={PAGE_TITLE}>{c.name}</h1>
          </div>
          <div className={`${CLUSTER} gap-1`}>
            {/* A referrer's own person is a key person already: there is nothing to toggle. */}
            {!c.is_referrer && (
              <ToggleChip pressed={c.connector} disabled={starring} onClick={() => void toggleConnector()}>Key connector</ToggleChip>
            )}
            <Button data-page-add="" variant="default" size="sm" onClick={() => setLogging(true)}>Add</Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            {meta.ai && <a data-slot="button" href="#research" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Research</a>}
            {c.phone && <a data-slot="button" href={`tel:${c.phone}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Call</a>}
            {c.email && <a data-slot="button" href={`mailto:${c.email}`} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Email</a>}
          </div>
        </div>
        <p className={`m-0 ${CAPTION}`}>
          {c.role && `${c.role} at `}
          <Link to={`/o/${c.org_slug}`} className={LINK}>{c.org_name}</Link>
        </p>
        {notice && <Alert variant="destructive"><AlertDescription>{notice}</AlertDescription></Alert>}
      </header>

      <div data-sheet="" data-sheet-row="" className={SPLIT}>
        <div data-sheet-stack="" className={MAIN_COL}>
          {suggestions.error ? (
            <Alert variant="destructive"><AlertDescription>{suggestions.error.message}</AlertDescription></Alert>
          ) : messages && messages.length > 0 && (
            <Panel>
              <PanelHeader>
                <PanelTitle>Suggested messages</PanelTitle>
                <PanelAction><PanelCount>{messages.length}</PanelCount></PanelAction>
              </PanelHeader>
              <PanelContent>
                <Rows aria-label="Suggested messages">
                  {messages.map((m) => (
                    <li key={m.id}><SuggestedMessage message={m} onChanged={() => { suggestions.reload(); history.reload() }} /></li>
                  ))}
                </Rows>
              </PanelContent>
            </Panel>
          )}
          {planned.length > 0 && (
            <Panel>
              <PanelHeader>
                <PanelTitle>{`Planned with ${c.name}`}</PanelTitle>
              </PanelHeader>
              <PanelContent>
                <Rows as="ol" aria-label="Planned steps">
                  {planned.map((s) => (
                    <li key={s.id}>
                      <StepEntry
                        kind="next" type={s.type} channel={s.channel} at={s.due}
                        time={s.start_time ? timeSpan(s.start_time, s.duration_minutes) : undefined}
                        meta="Planned"
                        people={s.contact_ids.filter((p) => p !== c.id).map((p) => names.get(p)).filter((n): n is string => !!n)}
                        text={s.text || <span className="text-muted-foreground">No words yet</span>}
                        onDone={() => void tick(s)}
                        doneDisabled={ticking || !s.text.trim()}
                        doneLabel={`Mark done: ${s.text || 'step'}`}
                      />
                    </li>
                  ))}
                </Rows>
              </PanelContent>
            </Panel>
          )}
          <Panel>
            <PanelHeader>
              <PanelTitle>{`With ${c.name}`}</PanelTitle>
            </PanelHeader>
            <PanelContent>
              {history.error ? (
                <Alert variant="destructive"><AlertDescription>{history.error.message}</AlertDescription></Alert>
              ) : !history.data ? (
                <Loading />
              ) : history.data.length === 0 ? (
                <EmptyNote variant="boxed">Nothing logged with {c.name} yet.</EmptyNote>
              ) : (
                <Rows as="ol">
                  {history.data.map((i) => (
                    <li key={i.id}>
                      <StepEntry
                        kind="past" type={i.type} channel={i.channel} at={i.happened_at} time={clock(i.happened_at)}
                        meta={ownerName(meta.owners, i.author_email)} text={i.summary}
                        next={i.next_step ? { text: i.next_step, due: i.next_step_due } : undefined}
                        people={i.contact_ids.filter((p) => p !== c.id).map((p) => names.get(p)).filter((n): n is string => !!n)}
                      />
                    </li>
                  ))}
                </Rows>
              )}
            </PanelContent>
          </Panel>
          <ResearchSection subject={{ kind: 'contact', id: c.id }} orgId={c.org_id} people={people} />
        </div>
        <div data-sheet-stack="" className={SIDE_COL}>
          <Panel>
            <PanelHeader>
              <PanelTitle>Details</PanelTitle>
            </PanelHeader>
            <PanelContent>
              <Facts>
                {details.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
              </Facts>
              {c.notes && <p className="m-0 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{c.notes}</p>}
            </PanelContent>
          </Panel>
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
