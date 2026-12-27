import { FormField } from '@/components/ui/form-field'
import { Button } from '@tiagopedras/tenon/react'
import { useState } from 'react'
import { api } from '../api/endpoints'
import { useApi } from '../lib/useApi'

function FeedLink({ label, hint, url }: { label: string; hint: string; url: string }) {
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
    <div className="flex flex-wrap items-end gap-2">
      <FormField label={label} hint={hint} readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <Button size="sm" variant="outline" onClick={() => void copy()} aria-label={`Copy the ${label} link`}>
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
    <details>
      <summary className="cursor-pointer text-sm">Calendar feeds</summary>
      <div className="mt-2 flex flex-col gap-4">
        <p className="m-0 text-xs text-muted-foreground">
          Subscribe to a link in your calendar app. Each one is private: anyone who has it can read the feed, so share it with nobody.
        </p>
        {actions && <FeedLink label="Your actions" hint="Next steps on records you own" url={actions} />}
        {meetings && <FeedLink label="Lead and client meetings" hint="Shared with the team" url={meetings} />}
      </div>
    </details>
  )
}
