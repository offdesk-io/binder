import { Button } from '@/components/ui/button'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Contact } from '../../api/types'
import { ContactForm } from '../../components/ContactForm'
import { Loading } from '../../components/Loading'
import { Star } from '../../components/Star'
import { relationshipTone } from '../../lib/colour'
import { channelLabel, label } from '../../lib/format'
import type { Loaded } from '../../lib/useApi'
import { Section } from './Section'

export function PeopleSection({ orgId, contacts, onChanged }: { orgId: number; contacts: Loaded<Contact[]>; onChanged?: () => void }) {
  const [editing, setEditing] = useState<Contact | 'new'>()
  const done = () => {
    setEditing(undefined)
    contacts.reload()
    onChanged?.()
  }
  return (
    <>
      <Section
        id="people"
        title="People"
        action={<Button size="sm" variant="outline" onClick={() => setEditing('new')}>Add person</Button>}
      >
        {contacts.error ? (
          <Alert variant="destructive"><AlertDescription>{contacts.error.message}</AlertDescription></Alert>
        ) : !contacts.data ? (
          <Loading />
        ) : contacts.data.length === 0 ? (
          <EmptyNote>No one yet. Add the people you talk to.</EmptyNote>
        ) : (
          <ul className="tn-custom-rows tn-custom-people">
            {contacts.data.map((c) => (
              <li key={c.id}>
                <div className="tn-cluster">
                  <span className="tn-custom-person-name">
                    {(c.connector || c.is_referrer) && <Star />}
                    <Link to={`/c/${c.id}`}>{c.name}</Link>
                  </span>
                  {c.is_primary && <ToneBadge variant="accent">Talk to</ToneBadge>}
                  {c.relationship && <ToneBadge variant={relationshipTone(c.relationship)}>{label(c.relationship)}</ToneBadge>}
                </div>
                <div className="tenon-caption tn-custom-faint">{[c.role, c.email, c.phone, c.preferred_channel && `Prefers ${channelLabel(c.preferred_channel)}`].filter(Boolean).join(' · ')}</div>
                <Button className="tn-custom-person-edit" size="sm" variant="ghost" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>Edit</Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <ContactForm
        open={editing !== undefined}
        orgId={orgId}
        contact={editing === 'new' ? undefined : editing}
        onClose={() => setEditing(undefined)}
        onSaved={done}
        onDeleted={done}
      />
    </>
  )
}
