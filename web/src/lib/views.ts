import type { PathChoice } from './useUrlState'

/** The two ways a page of stages is drawn: a list grouped by stage, or a board of columns. */
export type View = 'list' | 'board'
export const VIEWS: readonly View[] = ['list', 'board']
/** /leads/list and /leads/board. The board is the default. An older version kept the view under another key, written on
 * a mere visit, so what it holds says nothing about what someone chose and is left unread. */
export const LEADS_VIEW: PathChoice<View> = {
  base: '/leads', values: VIEWS, fallback: 'board', remember: 'binder.leads.view',
}

/** /partners/partners and /partners/referrers. The kind was kept as 'partner' or 'referrer' before. */
export type PartnersKind = 'partners' | 'referrers'
export const PARTNERS_KIND: PathChoice<PartnersKind> = {
  base: '/partners', values: ['partners', 'referrers'], fallback: 'partners', remember: 'binder.partners.kind',
  was: { partner: 'partners', referrer: 'referrers' },
}
/** The Partners page's List | Board choice, kept in the address as ?view=. */
export const PARTNERS_VIEW_KEY = 'binder.partners.layout'

/** A last page saved before the board became the default can name the list only because it was the old default. Until a
 * view has been kept under today's key, the list is dropped from it. */
export function withoutOldList(path: string): string {
  const url = new URL(path, 'http://binder')
  const unchosen = (key: string) => localStorage.getItem(key) === null
  if (url.pathname === '/leads/list' && unchosen(LEADS_VIEW.remember)) url.pathname = '/leads'
  if (url.pathname.startsWith('/partners') && url.searchParams.get('view') === 'list' && unchosen(PARTNERS_VIEW_KEY)) url.searchParams.delete('view')
  return url.pathname + url.search
}

/** /people/people (the key people) and /people/thanks (the year-end checklist). */
export type PeopleMode = 'people' | 'thanks'
export const PEOPLE_VIEW: PathChoice<PeopleMode> = {
  base: '/people', values: ['people', 'thanks'], fallback: 'people', remember: 'binder.people.view',
}
