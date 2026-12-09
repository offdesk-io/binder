import { Button, Input } from '@tiagopedras/tenon'
import { useState } from 'react'
import { api } from '../api/endpoints'
import { useApi } from '../lib/useApi'

function Link({ label, url }: { label: string; url: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false) // the field is selectable, so the link can still be copied by hand
    }
  }
  return (
    <div className="tn-cluster">
      <Input readOnly aria-label={label} value={url} onFocus={(e) => e.currentTarget.select()} />
      <Button size="sm" variant="secondary" onClick={() => void copy()} aria-label={`Copy the ${label} link`}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

/** The two calendar feeds, to subscribe to in Apple Calendar or Infomaniak: the person's own Actions and the shared
 * Meetings. Folded away at the foot of the Calendar. Not shown at all when the server has no feeds set up. */
export function CalendarFeeds() {
  const links = useApi(() => api.feedLinks(), [])
  if (!links.data?.enabled) return null
  const { actions, meetings } = links.data
  return (
    <details className="tn-custom-feeds">
      <summary className="tenon-body">Calendar feeds</summary>
      <div className="tn-stack">
        <p className="tenon-caption tn-custom-faint">
          Subscribe to a link in your calendar app. Each one is private: anyone who has it can read the feed, so share it with nobody.
        </p>
        {actions && <Link label="Your actions" url={actions} />}
        {meetings && <Link label="Lead and client meetings" url={meetings} />}
      </div>
    </details>
  )
}
