import * as React from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/* The app's top bar, as the look preview draws it: brand, the views as line
 * tabs, a search slot, actions, and a Sign out form. Below 768px the bar
 * wraps and the search takes a row of its own. The tabs are links drawn by
 * `renderLink`, so a router's link can stand in, and it is given the class to
 * put on the link: the theme's line Tabs trigger, with the page's own tab
 * underlined. */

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
  /** The tab's class. Put it on the link, or the tab style is lost. */
  className: string
  current: boolean
  children: React.ReactNode
}

const TAB = cn(
  'relative inline-flex h-[calc(100%-1px)] items-center justify-center px-3 text-sm font-medium whitespace-nowrap text-foreground/60 no-underline transition-colors outline-none',
  'hover:text-foreground hover:no-underline focus-visible:rounded-2xl focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:text-muted-foreground dark:hover:text-foreground',
  'aria-[current=page]:text-foreground',
  'after:absolute after:inset-x-0 after:bottom-[-5px] after:h-0.5 after:bg-foreground after:opacity-0 after:transition-opacity aria-[current=page]:after:opacity-100',
)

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
  /** The wordmark, usually a link home. */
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
        'sticky top-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background px-4 py-2 text-sm text-foreground md:flex-nowrap',
        className,
      )}
    >
      {brand && <div className="flex shrink-0 items-center [&_a]:flex">{brand}</div>}
      {tabs && tabs.length > 0 && (
        <nav aria-label="Main" className="min-w-0 overflow-x-auto md:flex-1">
          <ul className="m-0 flex h-8 w-max list-none items-center gap-1 p-[3px]">
            {tabs.map((t) => <li key={t.to} className="h-full">{renderLink({ tab: t, className: TAB, current: !!t.current, children: t.label })}</li>)}
          </ul>
        </nav>
      )}
      {!tabs?.length && <div className="flex-1 max-md:hidden" />}
      {search && <div className="order-last min-w-0 flex-[1_1_100%] md:order-none md:w-56 md:flex-none">{search}</div>}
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
