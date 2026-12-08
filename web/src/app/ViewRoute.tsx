import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { rememberedView, viewInPath, type PathChoice } from '../lib/useUrlState'

/** A page whose view is the last part of its path. A path with no view, or one the page does not have, gets the
 * remembered view written in, in place, keeping the query. The page itself stays mounted from one view to the next. */
export function ViewRoute<T extends string>({ choice, children }: { choice: PathChoice<T>; children: ReactNode }) {
  const { pathname, search, state } = useLocation()
  if (!viewInPath(choice, pathname)) {
    return <Navigate to={{ pathname: `${choice.base}/${rememberedView(choice)}`, search }} state={state} replace />
  }
  return <>{children}</>
}
