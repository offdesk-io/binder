import { EmptyNote } from '@/components/ui/empty-note'
import { Rows } from '@/components/ui/rows'
import { Link } from 'react-router-dom'
import type { Org } from '../../api/types'
import { LINK, CLUSTER } from '../../lib/classes'
import { StatusTag } from '../../components/StatusTag'
import { Section } from './Section'

/** What a partner or referrer brought in, each linking to its page with its status. */
export function IntroducedSection({ org }: { org: Org }) {
  if (org.kind !== 'partner' && org.kind !== 'referrer') return null
  return (
    <Section id="introduced" title="Introduced" count={org.introduced.length}>
      {org.introduced.length === 0 ? (
        <EmptyNote>Nobody introduced yet.</EmptyNote>
      ) : (
        <Rows>
          {org.introduced.map((i) => (
            <li key={i.id}>
              <div className={CLUSTER}>
                <Link to={`/o/${i.slug}`} className={LINK}>{i.name}</Link>
                <StatusTag status={i.status} />
              </div>
            </li>
          ))}
        </Rows>
      )}
    </Section>
  )
}
