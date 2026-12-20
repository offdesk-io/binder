import * as React from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/* The app's top bar, written on Tailwind from Tenon's AppHeader: brand, the
 * views as one segmented pill, a search slot, actions, and a Sign out form.
 * Below 768px the bar wraps and the search takes a row of its own. The tabs
 * are drawn by `renderLink`, so a router's link can stand in, and it is given
 * the class to put on the link. */

export interface AppTab {
  /** Where the tab goes. Also its key, so two tabs never share one. */
  to: string
  label: string
  /** Match the address exactly, for a tab at "/". Passed on to `renderLink`. */
  end?: boolean
  /** The tab of the view on screen. The default link marks it `aria-current="page"`. */
  current?: boolean
}

export interface AppHeaderLinkProps {
  tab: AppTab
  /** The tab's class. Put it on the link, or the pill style is lost. */
  className: string
  current: boolean
  children: React.ReactNode
}

const TAB =
  'inline-flex items-center gap-1.5 rounded-default px-3 py-1 font-label text-sm font-semibold whitespace-nowrap text-muted-foreground no-underline hover:text-foreground hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-raised'

const plainLink = ({ tab, className, current, children }: AppHeaderLinkProps) => (
  <a href={tab.to} className={className} aria-current={current ? 'page' : undefined}>{children}</a>
)

function AppHeader({
  brand,
  tabs,
  renderLink = plainLink,
  search,
  actions,
  signOut,
  className,
}: {
  /** The wordmark, usually a link home. Left out when the page is framed and the host shows its own. */
  brand?: React.ReactNode
  tabs?: AppTab[]
  renderLink?: (props: AppHeaderLinkProps) => React.ReactNode
  /** Between the tabs and the actions, pushed right. On a phone it takes a row of its own. */
  search?: React.ReactNode
  actions?: React.ReactNode
  /** Sign out after the actions: a POST form holding a small ghost button. `true` posts to `/auth/logout`. */
  signOut?: boolean | { action?: string }
  className?: string
}) {
  const action = signOut ? (typeof signOut === 'object' && signOut.action) || '/auth/logout' : null
  return (
    <header
      data-slot="app-header"
      className={cn(
        'sticky top-0 z-20 box-border flex h-[var(--tenon-app-header-height)] flex-nowrap items-center gap-x-3.5 gap-y-2.5 border-b border-border bg-card px-4 font-sans text-body text-foreground',
        'max-md:h-auto max-md:min-h-[var(--tenon-app-header-height)] max-md:flex-wrap max-md:py-2.5',
        className,
      )}
    >
      {brand && <div className="flex items-center [&_a]:flex">{brand}</div>}
      {tabs && tabs.length > 0 && (
        <nav aria-label="Main">
          <ul className="m-0 inline-flex list-none gap-0.75 rounded-md bg-secondary p-0.75">
            {tabs.map((t) => <li key={t.to}>{renderLink({ tab: t, className: TAB, current: !!t.current, children: t.label })}</li>)}
          </ul>
        </nav>
      )}
      <div className="flex-auto max-md:hidden" />
      {search && <div className="min-w-0 flex-[0_200px] *:w-full max-md:order-3 max-md:flex-[100%]">{search}</div>}
      {(actions || action) && (
        <div className="ml-auto flex items-center gap-2">
          {actions}
          {action && (
            <form className="m-0 flex" method="post" action={action}>
              <Button size="sm" variant="ghost" type="submit">Sign out</Button>
            </form>
          )}
        </div>
      )}
    </header>
  )
}

export { AppHeader }
