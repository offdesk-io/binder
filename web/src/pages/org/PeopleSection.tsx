import { RiAddLine, RiMailLine, RiPhoneLine } from '@remixicon/react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@tiagopedras/tenon/react'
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
import { channelLabel, label, languageLabel } from '../../lib/format'
import type { Loaded } from '../../lib/useApi'
import { useOffdesk } from '../../lib/useOffdesk'
import { Section } from './Section'

/** A person's initials from their name: the first letters of the first two words. */
const nameInitials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')

export function PeopleSection({ orgId, contacts, onChanged }: { orgId: number; contacts: Loaded<Contact[]>; onChanged?: () => void }) {
  const [editing, setEditing] = useState<Contact | 'new'>()
  const offdesk = useOffdesk()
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
        action={<Button size="sm" variant="secondary" onClick={() => setEditing('new')}>{offdesk && <RiAddLine data-icon="inline-start" />}Add person</Button>}
      >
        {contacts.error ? (
          <Alert variant="destructive"><AlertDescription>{contacts.error.message}</AlertDescription></Alert>
        ) : !contacts.data ? (
          <Loading />
        ) : contacts.data.length === 0 ? (
          <EmptyNote>No one yet. Add the people you talk to.</EmptyNote>
        ) : (
          <ul className="flex flex-col gap-3">
            {contacts.data.map((c) => (
              <li key={c.id} className="flex items-start gap-3 text-sm">
                <Avatar className="size-8">
                  <AvatarFallback className="text-xs">{nameInitials(c.name)}</AvatarFallback>
                </Avatar>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-medium">
                    <Link to={`/c/${c.id}`} className="text-foreground underline-offset-4 hover:text-foreground hover:underline">{c.name}</Link>
                    {(c.connector || c.is_referrer) && <Star />}
                    {c.is_primary && <ToneBadge variant="accent">Talk to</ToneBadge>}
                    {c.relationship && <ToneBadge variant={relationshipTone(c.relationship)}>{label(c.relationship)}</ToneBadge>}
                  </span>
                  {c.role && <span className="text-muted-foreground">{c.role}</span>}
                  {(c.email || c.phone || c.preferred_channel || c.preferred_language) && (
                    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                      {c.email && <span className="flex min-w-0 items-center gap-1 break-all"><RiMailLine aria-hidden="true" className="size-3.5 shrink-0" />{c.email}</span>}
                      {c.phone && <span className="flex items-center gap-1"><RiPhoneLine aria-hidden="true" className="size-3.5 shrink-0" />{c.phone}</span>}
                      {(c.preferred_channel || c.preferred_language) && <span>Prefers {[c.preferred_channel && channelLabel(c.preferred_channel), c.preferred_language && languageLabel(c.preferred_language)].filter(Boolean).join(', ')}</span>}
                    </span>
                  )}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>Edit</Button>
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
