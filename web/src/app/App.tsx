import { EmptyNote } from '@/components/ui/empty-note'
import { useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import { Loading } from '../components/Loading'
import { pageToRestore } from '../lib/remembered'
import { LEADS_VIEW, PARTNERS_KIND, PEOPLE_VIEW, withoutOldList } from '../lib/views'
import { Layout } from './Layout'
import { CalendarPage } from '../pages/CalendarPage'
import { HomePage } from '../pages/HomePage'
import { ClientsPage } from '../pages/ClientsPage'
import { ContactPage } from '../pages/ContactPage'
import { OrgPage } from '../pages/OrgPage'
import { PeoplePage } from '../pages/PeoplePage'
import { PartnersPage } from '../pages/PartnersPage'
import { PipelinePage } from '../pages/PipelinePage'
import { SearchPage } from '../pages/SearchPage'
import { SessionProvider } from './session'
import { ViewRoute } from './ViewRoute'

/** An old address (/pipeline, /list). A drawer link (`?org=`) and the filters carry over. */
function Moved({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={{ pathname: to, search }} replace />
}

function NotFound() {
  return <EmptyNote>There is nothing at this address.</EmptyNote>
}

/** Whether the record a remembered page shows is still there. Only a 404 says no: any other failure is left for the
 * page itself to show. */
async function stillThere(path: string): Promise<boolean> {
  const url = new URL(path, 'http://binder')
  const page = url.pathname.match(/^\/o\/([^/]+)$/)?.[1]
  const slug = page ? decodeURIComponent(page) : url.searchParams.get('org')
  const contact = url.pathname.match(/^\/c\/(\d+)$/)?.[1]
  try {
    if (contact) await api.contact(Number(contact))
    else if (slug) await api.orgBySlug(slug)
    return true
  } catch (e) {
    return !(e instanceof ApiError && e.status === 404)
  }
}

/** The Overview, except on a session's first open at / with nothing after it: that goes back to the last page seen,
 * unless the record it showed is gone. */
function Home() {
  const { search, key } = useLocation()
  const [target] = useState(() => {
    const last = !search && key === 'default' ? pageToRestore() : undefined
    return last && withoutOldList(last)
  })
  const [go, setGo] = useState<boolean>()
  useEffect(() => {
    if (!target) return
    let live = true
    stillThere(target).then((ok) => { if (live) setGo(ok) })
    return () => { live = false }
  }, [target])
  if (target && go === undefined) return <Loading />
  if (target && go) return <Navigate to={target} replace />
  return <HomePage />
}

export function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="leads/:view?" element={<ViewRoute choice={LEADS_VIEW}><PipelinePage /></ViewRoute>} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="people/:view?" element={<ViewRoute choice={PEOPLE_VIEW}><PeoplePage /></ViewRoute>} />
          <Route path="partners/:view?" element={<ViewRoute choice={PARTNERS_KIND}><PartnersPage /></ViewRoute>} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="pipeline" element={<Moved to="/leads" />} />
          <Route path="list" element={<Moved to="/clients" />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="o/:slug" element={<OrgPage />} />
          <Route path="c/:id" element={<ContactPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </SessionProvider>
  )
}
