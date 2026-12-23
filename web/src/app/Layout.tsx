import {
  RiAddLine, RiCheckboxBlankCircleFill, RiCheckboxBlankCircleLine, RiContrast2Line, RiMoonLine, RiSubtractLine, RiSunLine,
  RiTerminalBoxLine,
} from '@remixicon/react'
import { AppHeader } from '@/components/ui/app-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { resolveTheme, useTheme, type Theme } from '@/components/theme-provider'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { OrgForm } from '../components/OrgForm'
import { isEmbedded } from '../lib/embedded'
import { useMarker } from '../lib/marker'
import { markOpened, rememberPage } from '../lib/remembered'
import { useIsPhone } from '../lib/useIsPhone'
import type { Org } from '../api/types'
import type { NewOrgContext, NewOrgPreset } from './newOrg'
import { SearchBox } from './SearchBox'
import { useSession } from './session'
import { Wordmark } from './Wordmark'

const NAV: { to: string; label: string; short?: string; end: boolean }[] = [
  { to: '/', label: 'Overview', end: true },
  { to: '/leads', label: 'Leads', end: false },
  { to: '/partners', label: 'Partners & referrers', short: 'Partners', end: false },
  { to: '/calendar', label: 'Calendar', end: false },
  { to: '/clients', label: 'Clients', end: false },
  { to: '/people', label: 'People', end: false },
]

// The header's Appearance menu. "System" is the OFFDESK pair following the OS; the last three are fallbacks.
const APPEARANCES: { value: Theme; name: string }[][] = [
  [{ value: 'system', name: 'System' }, { value: 'offdesk', name: 'OFFDESK light' }, { value: 'offdesk-dark', name: 'OFFDESK dark' }],
  [{ value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }, { value: '1984', name: '1984' }],
]
const APPEARANCE_ICON = {
  light: RiSunLine, dark: RiMoonLine, '1984': RiTerminalBoxLine, offdesk: RiContrast2Line, 'offdesk-dark': RiCheckboxBlankCircleFill,
}

/** On a phone the views are a tab bar at the foot of the screen; on a desktop they are the AppHeader's tabs. */
function Nav() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 min-h-14 border-t bg-background pb-[env(safe-area-inset-bottom)]">
      <ul className="m-0 grid list-none grid-cols-6 gap-0.5 px-1 py-1.5">
        {NAV.map((n) => (
          <li key={n.to}>
            <NavLink
              to={n.to}
              end={n.end}
              className="flex min-h-11 items-center justify-center px-0.5 text-center text-xs leading-tight font-medium text-muted-foreground no-underline hover:no-underline aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
            >
              {n.short ? <><span aria-hidden="true">{n.short}</span><span className="sr-only">{n.label}</span></> : n.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function Layout() {
  const { me } = useSession()
  const { theme, setTheme } = useTheme()
  const shown = resolveTheme(theme)
  const ShownIcon = APPEARANCE_ICON[shown]
  // The dot or rule button, temporary while the look is still being chosen.
  const [marker, setMarker] = useMarker()
  const nextMarker = marker === 'dot' ? 'rule' : 'dot'
  const phone = useIsPhone()
  // Inside the Offdesk shell, the shell shows the person and Sign out; the wordmark stays in Binder's own bar.
  const embedded = isEmbedded()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  // Every page seen is the last page, so the next session's first open of the Overview can come back to it.
  useEffect(() => { rememberPage(pathname + search) }, [pathname, search])
  useEffect(() => { markOpened() }, [])
  const [creating, setCreating] = useState(false)
  const [preset, setPreset] = useState<NewOrgPreset>()
  // A page that lists organisations registers here what to do with a new one; with none, it gets its own page.
  const created = useRef<((org: Org) => void) | null>(null)
  const context: NewOrgContext = { open: (p) => { setPreset(p); setCreating(true) }, created }
  return (
    <>
      <a className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-30 focus:bg-foreground focus:px-3 focus:py-2 focus:text-background" href="#main">Skip to content</a>
      <AppHeader
        brand={<Link to="/" aria-label="Binder, home"><Wordmark className="block h-[1.05rem] w-auto overflow-visible" /></Link>}
        tabs={phone ? undefined : NAV}
        renderLink={({ tab, className, children }) => (
          <NavLink to={tab.to} end={tab.end} className={className}>{children}</NavLink>
        )}
        search={<SearchBox />}
        // nginx answers /auth/logout and ends the Offdesk sign-in.
        signOut={!embedded}
        actions={
          <>
            <Button size="sm" onClick={() => context.open()}>
              <RiAddLine data-icon="inline-start" />
              New
            </Button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Appearance" />}>
                <ShownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-44">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Appearance</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={theme} onValueChange={(v: Theme) => setTheme(v)}>
                    {APPEARANCES.map((group, i) => (
                      <Fragment key={i}>
                        {i > 0 && <DropdownMenuSeparator />}
                        {group.map((a) => (
                          <DropdownMenuRadioItem key={a.value} value={a.value} closeOnClick>{a.name}</DropdownMenuRadioItem>
                        ))}
                      </Fragment>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {shown.startsWith('offdesk') && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Show column status as a ${nextMarker}`}
                onClick={() => setMarker(nextMarker)}
              >
                {nextMarker === 'rule' ? <RiSubtractLine /> : <RiCheckboxBlankCircleLine />}
              </Button>
            )}
            {!embedded && !phone && <span className="text-sm whitespace-nowrap text-muted-foreground">{me.name}</span>}
          </>
        }
      />
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 scroll-mt-24 p-4 pb-24 md:scroll-mt-16 md:pb-12 max-md:has-[[data-slot=page-bar]]:pb-40">
        <Outlet context={context} />
      </main>
      {phone && <Nav />}
      <OrgForm
        open={creating}
        preset={preset}
        onClose={() => setCreating(false)}
        onSaved={(o) => {
          setCreating(false)
          if (created.current) created.current(o)
          else navigate(`/o/${o.slug}`)
        }}
      />
    </>
  )
}
