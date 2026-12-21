import { RiAddLine, RiMoonLine, RiSunLine } from '@remixicon/react'
import { AppHeader } from '@/components/ui/app-header'
import { Button } from '@/components/ui/button'
import { useTheme } from '@/components/theme-provider'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { OrgForm } from '../components/OrgForm'
import { isEmbedded } from '../lib/embedded'
import { markOpened, rememberPage } from '../lib/remembered'
import { useIsPhone } from '../lib/useIsPhone'
import type { Org } from '../api/types'
import type { NewOrgContext, NewOrgPreset } from './newOrg'
import { SearchBox } from './SearchBox'
import { useSession } from './session'
import { Wordmark } from './Wordmark'

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/leads', label: 'Leads', end: false },
  { to: '/partners', label: 'Partners & referrers', end: false },
  { to: '/calendar', label: 'Calendar', end: false },
  { to: '/clients', label: 'Clients', end: false },
  { to: '/people', label: 'People', end: false },
]

/** On a phone the views are a tab bar at the foot of the screen; on a desktop they are the AppHeader's tabs. */
function Nav() {
  return (
    <nav aria-label="Main" className="tn-custom-tabs">
      <ul className="tn-nav tn-custom-tab-list">
        {NAV.map((n) => (
          <li key={n.to}><NavLink to={n.to} end={n.end}>{n.label}</NavLink></li>
        ))}
      </ul>
    </nav>
  )
}

export function Layout() {
  const { me } = useSession()
  const { setTheme } = useTheme()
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
      <a className="tn-skip-link" href="#main">Skip to content</a>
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
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Switch between light and dark"
              onClick={() => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
            >
              <RiSunLine className="hidden dark:block" />
              <RiMoonLine className="dark:hidden" />
            </Button>
            {!embedded && !phone && <span className="text-sm whitespace-nowrap text-muted-foreground">{me.name}</span>}
          </>
        }
      />
      <main id="main" tabIndex={-1} className="tn-custom-main">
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
