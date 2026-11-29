import { Column, DrawerSection, type ColumnProps } from '@tiagopedras/tenon'
import { createContext, useContext, type ReactNode } from 'react'
import { readChoice, writeChoice } from '../../lib/remembered'

/** Where an organisation's sections are drawn: on its own page, or in the drawer over a list. */
export type Frame = 'page' | 'drawer'
export const FrameContext = createContext<Frame>('page')
export const useFrame = () => useContext(FrameContext)

const key = (id: string) => `binder.drawer.${id}`
const FOLD = ['open', 'closed'] as const

interface SectionProps extends Pick<ColumnProps, 'count' | 'titleAfter'> {
  /** The section's element id (a link like #research points at it), and the key its open state is remembered under
   * in the drawer. */
  id: string
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}

/**
 * One section of an organisation: a Tenon Column with an h2 on the page, and in the drawer a Tenon DrawerSection
 * (a collapsible h3, like Bench's) whose open state is kept per device.
 */
export function Section({ id, title, action, count, titleAfter, children }: SectionProps) {
  const frame = useFrame()
  if (frame === 'page') {
    return <Column id={id} titleAs="h2" title={title} action={action} count={count} titleAfter={titleAfter}>{children}</Column>
  }
  // Only the drawer folds, so only the drawer touches storage. DrawerSection reports a change only when the reader
  // makes one, so drawing a section never writes.
  return (
    <DrawerSection
      id={id}
      title={<>{title}{titleAfter}</>}
      count={count}
      action={action}
      open={readChoice(key(id), FOLD, 'open') === 'open'}
      collapseKey={id}
      onToggle={(now) => writeChoice(key(id), now ? 'open' : 'closed')}
    >
      {children}
    </DrawerSection>
  )
}
