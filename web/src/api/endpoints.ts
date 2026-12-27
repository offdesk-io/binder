import { request } from './client'
import type {
  ActivityItem, AttentionItem, CalendarFeed, Contact, FeedLinks, ContactInput, ContactPatch, Interaction, InteractionInput,
  InteractionPatch, KeyPerson, Kind, Meta, NextStepDone, Org, OrgInput, OrgMove, OrgPatch, Research, SearchHit, Step, StepDone, StepInput,
  StepPatch, Suggestion, SuggestionClose, Summary, Thanks, ThanksItem, ThanksPut, TimelineItem, TrendBy, Trends, UpcomingStep, Who, Work,
} from './types'

export type OrgSort = 'updated' | 'name' | 'last_contact' | 'value' | 'won' | 'board'

export interface OrgFilters {
  kind?: Kind | ''
  status?: string
  /** True keeps only records ever moved to `won` (the Pipeline's Won column asks with kind "client"),
   * newest won first unless `sort` says otherwise. False keeps those never won. */
  won?: boolean
  sort?: OrgSort
}

function query(params: Record<string, string | undefined>): string {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) s.set(k, v)
  const text = s.toString()
  return text ? `?${text}` : ''
}

const slug = (s: string) => encodeURIComponent(s)

export const api = {
  whoami: () => request<Who>('GET', '/api/whoami'),
  meta: () => request<Meta>('GET', '/api/meta'),
  feedLinks: () => request<FeedLinks>('GET', '/api/feeds/links'),
  search: (q: string) => request<SearchHit[]>('GET', `/api/search${query({ q })}`),
  attention: () => request<AttentionItem[]>('GET', '/api/attention'),
  activity: (limit = 30) => request<ActivityItem[]>('GET', `/api/activity?limit=${limit}`),
  /** No `since` means from the oldest thing recorded. */
  upcomingSteps: (limit = 10) => request<UpcomingStep[]>('GET', `/api/steps/upcoming${query({ limit: String(limit) })}`),
  trends: (by: TrendBy, since?: string) => request<Trends>('GET', `/api/trends${query({ since, by })}`),

  /** Both days included. */
  calendar: (from: string, to: string) => request<CalendarFeed>('GET', `/api/calendar${query({ from, to })}`),

  orgs: ({ won, ...f }: OrgFilters = {}) =>
    request<Org[]>('GET', `/api/orgs${query({ ...f, won: won === undefined ? undefined : String(won) })}`),
  orgBySlug: (s: string) => request<Org>('GET', `/api/orgs/by-slug/${slug(s)}`),
  createOrg: (body: OrgInput) => request<Org>('POST', '/api/orgs', body),
  patchOrg: (id: number, body: OrgPatch) => request<Org>('PATCH', `/api/orgs/${id}`, body),
  /** A card put down on the board: its stage and its place, saved together. */
  moveOrg: (id: number, body: OrgMove) => request<Org>('POST', `/api/orgs/${id}/move`, body),
  nextStepDone: (id: number, body: NextStepDone) => request<Org>('POST', `/api/orgs/${id}/next-step/done`, body),
  deleteOrg: (id: number) => request<void>('DELETE', `/api/orgs/${id}`),

  addStep: (orgId: number, body: StepInput) => request<Step>('POST', `/api/orgs/${orgId}/steps`, body),
  patchStep: (id: number, body: StepPatch) => request<Step>('PATCH', `/api/steps/${id}`, body),
  /** Logs the step and deletes it; gives back the organisation. */
  stepDone: (id: number, body: StepDone) => request<Org>('POST', `/api/steps/${id}/done`, body),
  deleteStep: (id: number) => request<void>('DELETE', `/api/steps/${id}`),

  /** Open messages only, newest first. */
  suggestions: (limit = 100) => request<Suggestion[]>('GET', `/api/suggestions${query({ limit: String(limit) })}`),
  orgSuggestions: (orgId: number) => request<Suggestion[]>('GET', `/api/orgs/${orgId}/suggestions`),
  dismissSuggestion: (id: number, body: SuggestionClose) => request<Suggestion>('POST', `/api/suggestions/${id}/dismiss`, body),
  /** Logs the message in the timeline and closes it. */
  suggestionSent: (id: number, body: SuggestionClose) => request<Suggestion>('POST', `/api/suggestions/${id}/sent`, body),

  contacts: (orgId: number) => request<Contact[]>('GET', `/api/orgs/${orgId}/contacts`),
  contact: (id: number) => request<Contact>('GET', `/api/contacts/${id}`),
  createContact: (orgId: number, body: ContactInput) => request<Contact>('POST', `/api/orgs/${orgId}/contacts`, body),
  patchContact: (id: number, body: ContactPatch) => request<Contact>('PATCH', `/api/contacts/${id}`, body),
  deleteContact: (id: number) => request<void>('DELETE', `/api/contacts/${id}`),
  people: (q?: string) => request<KeyPerson[]>('GET', `/api/people${query({ q })}`),

  timeline: (orgId: number) => request<TimelineItem[]>('GET', `/api/orgs/${orgId}/timeline`),
  contactInteractions: (contactId: number) => request<Interaction[]>('GET', `/api/contacts/${contactId}/interactions`),
  createInteraction: (orgId: number, body: InteractionInput) =>
    request<Interaction>('POST', `/api/orgs/${orgId}/interactions`, body),
  patchInteraction: (id: number, body: InteractionPatch) => request<Interaction>('PATCH', `/api/interactions/${id}`, body),
  deleteInteraction: (id: number) => request<void>('DELETE', `/api/interactions/${id}`),
  orgResearch: (orgId: number) => request<Research[]>('GET', `/api/orgs/${orgId}/research`),
  contactResearch: (contactId: number) => request<Research[]>('GET', `/api/contacts/${contactId}/research`),
  research: (id: number) => request<Research>('GET', `/api/research/${id}`),
  startOrgResearch: (orgId: number) => request<Research>('POST', `/api/orgs/${orgId}/research`),
  startContactResearch: (contactId: number) => request<Research>('POST', `/api/contacts/${contactId}/research`),
  work: (orgId: number) => request<Work>('GET', `/api/orgs/${orgId}/work`),
  summarise: (orgId: number, text: string) => request<Summary>('POST', '/api/summarise', { org_id: orgId, text }),

  thanks: (year: number) => request<ThanksItem[]>('GET', `/api/thanks?year=${year}`),
  putThanks: (contactId: number, year: number, body: ThanksPut) =>
    request<Thanks>('PUT', `/api/thanks/${contactId}/${year}`, body),
}
