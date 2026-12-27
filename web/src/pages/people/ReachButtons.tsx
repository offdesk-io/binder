import { buttonVariants } from '@tiagopedras/tenon/react'
import type { KeyPerson } from '../../api/types'
import { safeHref } from '../../lib/format'

/** One tap to reach someone: Email, Call and LinkedIn, each only when there is something to reach them on. */
export function ReachButtons({ c }: { c: Pick<KeyPerson, 'name' | 'email' | 'phone' | 'linkedin_url'> }) {
  const linkedin = safeHref(c.linkedin_url)
  if (!c.email && !c.phone && !linkedin) return null
  return (
    <span className="flex flex-wrap gap-1 max-md:[&>*]:flex-[1_1_100%] max-md:[&>*]:justify-center">
      {c.email && (
        <a data-slot="button" href={`mailto:${c.email}`} aria-label={`Email ${c.name}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Email</a>
      )}
      {c.phone && (
        <a data-slot="button" href={`tel:${c.phone}`} aria-label={`Call ${c.name}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Call</a>
      )}
      {linkedin && (
        <a data-slot="button" href={linkedin} target="_blank" rel="noreferrer" aria-label={`${c.name} on LinkedIn`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          LinkedIn
        </a>
      )}
    </span>
  )
}
