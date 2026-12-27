import { Alert, AlertDescription } from '@tiagopedras/tenon/react'
import { Rows } from '@/components/ui/rows'
import type { Suggestion } from '../../api/types'
import { SuggestedMessage } from '../../components/SuggestedMessage'
import { Section } from './Section'

interface Props {
  /** The record's open messages, or undefined while they load. */
  messages: Suggestion[] | undefined
  error?: Error
  /** After a message is dismissed or marked sent: load the list again, and the timeline, which a sent one joins. */
  onChanged: () => void
}

/** The messages written for this record, above its next steps. Left out while there are none, since nothing here can be
 * added by hand. */
export function SuggestionsSection({ messages, error, onChanged }: Props) {
  if (error) return <Section id="suggested-messages" title="Suggested messages"><Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert></Section>
  if (!messages || messages.length === 0) return null
  return (
    <Section id="suggested-messages" title="Suggested messages" count={messages.length}>
      <Rows aria-label="Suggested messages">
        {messages.map((m) => <li key={m.id}><SuggestedMessage message={m} onChanged={onChanged} /></li>)}
      </Rows>
    </Section>
  )
}
