import { SheetSection } from '@/components/ui/sheet-section'
import { createContext, useContext, type ReactNode } from 'react'
import { Panel, PanelAction, PanelContent, PanelCount, PanelHeader, PanelTitle } from '@tiagopedras/tenon/react'
import { readChoice, writeChoice } from '../../lib/remembered'

/** Where an organisation's sections are drawn: on its own page, or in the drawer over a list. */
export type Frame = 'page' | 'drawer'
export const FrameContext = createContext<Frame>('page')
export const useFrame = () => useContext(FrameContext)

const key = (id: string) => `binder.drawer.${id}`
const FOLD = ['open', 'closed'] as const

interface SectionProps {
  count?: number
  /** Sits right after the title. */
  titleAfter?: ReactNode
  /** The section's element id (a link like #research points at it), and the key its open state is remembered under
   * in the drawer. */
  id: string
  title: ReactNode
  action?: ReactNode
  children: ReactNode
}

/**
 * One section of an organisation: a Panel with an h2 on the page, and in the drawer a SheetSection
 * (a collapsible h3, like Bench's) whose open state is kept per device.
 */
export function Section({ id, title, action, count, titleAfter, children }: SectionProps) {
  const frame = useFrame()
  if (frame === 'page') {
    return (
      <Panel id={id}>
        <PanelHeader>
          <div className="flex min-w-0 items-center gap-2">
            <PanelTitle>{title}</PanelTitle>
            {titleAfter}
          </div>
          <PanelAction>
            {count != null && <PanelCount>{count}</PanelCount>}
            {action}
          </PanelAction>
        </PanelHeader>
        <PanelContent>{children}</PanelContent>
      </Panel>
    )
  }
  // Only the drawer folds, so only the drawer touches storage. SheetSection reports a change only when the reader
  // makes one, so drawing a section never writes.
  return (
    <SheetSection
      id={id}
      title={<>{title}{titleAfter}</>}
      count={count}
      action={action}
      open={readChoice(key(id), FOLD, 'open') === 'open'}
      collapseKey={id}
      onToggle={(now) => writeChoice(key(id), now ? 'open' : 'closed')}
    >
      {children}
    </SheetSection>
  )
}
