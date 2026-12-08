import type { PathChoice } from './useUrlState'

/** The two ways a page of stages is drawn: a list grouped by stage, or a board of columns. */
export type View = 'list' | 'board'
export const VIEWS: readonly View[] = ['list', 'board']
/** The board was kept as 'columns' before the view moved into the address. */
export const VIEW_WAS: Record<string, View> = { columns: 'board' }

/** /leads/list and /leads/board. */
export const LEADS_VIEW: PathChoice<View> = {
  base: '/leads', values: VIEWS, fallback: 'list', remember: 'binder.pipeline.view', was: VIEW_WAS,
}

/** /partners/partners and /partners/referrers. The kind was kept as 'partner' or 'referrer' before. */
export type PartnersKind = 'partners' | 'referrers'
export const PARTNERS_KIND: PathChoice<PartnersKind> = {
  base: '/partners', values: ['partners', 'referrers'], fallback: 'partners', remember: 'binder.partners.kind',
  was: { partner: 'partners', referrer: 'referrers' },
}
/** The Partners page's List | Board choice, kept in the address as ?view=. */
export const PARTNERS_VIEW_KEY = 'binder.partners.view'

/** /people/people (the key people) and /people/thanks (the year-end checklist). */
export type PeopleMode = 'people' | 'thanks'
export const PEOPLE_VIEW: PathChoice<PeopleMode> = {
  base: '/people', values: ['people', 'thanks'], fallback: 'people', remember: 'binder.people.view',
}
