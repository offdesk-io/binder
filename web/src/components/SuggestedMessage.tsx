import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Suggestion } from '../api/types'
import { label } from '../lib/format'
import { saveErrorText } from '../lib/forms'

interface Props {
  message: Suggestion
  /** Names the organisation, linking to it, for a list that mixes several. */
  showOrg?: boolean
  /** After Dismiss or Mark sent, so the lists and the timeline load again. A stale message ends here too, since the
   * reload shows it as it is now. */
  onChanged: () => void
}

/** One suggested message: who it is for and why, the text, a line saying to read a draft before sending it, and Copy,
 * Dismiss and Mark sent. Nothing is sent from here: Mark sent only logs that the owner sent it. */
export function SuggestedMessage({ message: m, showOrg, onChanged }: Props) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function copy() {
    try {
      await navigator.clipboard.writeText(m.text)
      setCopied(true)
    } catch {
      setCopied(false) // the text is on the page, so it can still be copied by hand
    }
  }

  async function close(call: typeof api.dismissSuggestion) {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await call(m.id, { updated_at: m.updated_at })
      onChanged()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) onChanged()
      else setError(saveErrorText(e))
    } finally {
      setBusy(false)
    }
  }

  const to = [m.contact_name && `To ${m.contact_name}`, m.channel && `on ${label(m.channel)}`].filter(Boolean).join(' ')
  return (
    <article className="tn-custom-message tn-stack">
      {(showOrg || to || m.reason) && (
        <p className="tenon-caption tn-custom-muted tn-custom-message-head">
          {showOrg && <Link to={`/o/${m.org_slug}`}>{m.org_name}</Link>}
          {to && <span>{to}</span>}
          {m.reason && <span>{m.reason}</span>}
        </p>
      )}
      <blockquote className="tenon-body tn-custom-message-text">{m.text}</blockquote>
      {m.draft && <p className="tenon-caption tn-custom-faint">Draft, read it before sending.</p>}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="tn-cluster">
        <Button size="sm" variant="secondary" onClick={() => void copy()} aria-label={`Copy the message${showOrg ? ` for ${m.org_name}` : ''}`}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => void close(api.suggestionSent)}
          aria-label={`Mark sent${showOrg ? ` for ${m.org_name}` : ''}`}>Mark sent</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void close(api.dismissSuggestion)}
          aria-label={`Dismiss the message${showOrg ? ` for ${m.org_name}` : ''}`}>Dismiss</Button>
      </div>
    </article>
  )
}
