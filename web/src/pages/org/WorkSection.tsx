import { Spinner } from '@/components/ui/spinner'
import { ToneBadge } from '@/components/ui/tone-badge'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { EmptyNote } from '@/components/ui/empty-note'
import { useEffect } from 'react'
import { api } from '../../api/endpoints'
import type { BenchTask } from '../../api/types'
import { Loading } from '../../components/Loading'
import { taskTone } from '../../lib/colour'
import { clock, day, safeHref } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { Section } from './Section'

/** While a refresh runs, the page asks again this often... */
export const WORK_RELOAD_MS = 3000
/** ...and stops asking this long after it started, which is longer than Bench's 10s timeout. */
export const WORK_STOP_MS = 20000

interface Props {
  orgId: number
  slug: string
  /** What the record is called: a referrer is a person. */
  noun?: 'organisation' | 'person'
  reloadMs?: number
  stopMs?: number
}

function caption(task: BenchTask, finished: boolean): string {
  if (task.cancelled) return task.done_on ? `Cancelled ${day(task.done_on)}` : 'Cancelled'
  if (finished) return `Done ${day(task.done_on)}`
  return [task.due && `Due ${day(task.due)}`, task.assignee].filter(Boolean).join(' · ')
}

/** A short list of lines with bullets. */
const TIGHT = 'm-0 flex list-disc flex-col gap-1 pl-4 [&>li]:[overflow-wrap:anywhere]'

/** An open task shows its column as a tag. A finished one puts its caption (Done or Cancelled, and the day) in a tag
 * of the column's colour: Done is success, and Cancelled is muted. */
function TaskLine({ task, finished }: { task: BenchTask; finished: boolean }) {
  const href = safeHref(task.url) ?? undefined
  const text = caption(task, finished)
  return (
    <li>
      <div className="flex flex-wrap items-center gap-2">
        <a className={task.cancelled ? 'text-muted-foreground' : undefined} href={href} target="_blank" rel="noopener noreferrer">{task.title}</a>
        {!finished && <ToneBadge variant={taskTone(task.state)}>{task.state}</ToneBadge>}
      </div>
      {finished ? (
        <div><ToneBadge variant={taskTone(task.state)}>{text}</ToneBadge></div>
      ) : (
        text && <div className="text-xs text-muted-foreground">{text}</div>
      )}
    </li>
  )
}

export function WorkSection({ orgId, slug, noun = 'organisation', reloadMs = WORK_RELOAD_MS, stopMs = WORK_STOP_MS }: Props) {
  const work = useApi(() => api.work(orgId), [orgId])
  const reload = work.reload
  const refreshing = work.data?.refreshing === true
  // While the server is refreshing Bench, ask again every few seconds, and give up after stopMs in all.
  useEffect(() => {
    if (!refreshing) return
    const every = setInterval(reload, reloadMs)
    const stop = setTimeout(() => clearInterval(every), stopMs)
    return () => {
      clearInterval(every)
      clearTimeout(stop)
    }
  }, [refreshing, reloadMs, stopMs, reload])

  const tasks = work.data?.tasks ?? []
  const open = tasks.filter((t) => !t.done && !t.cancelled)
  const done = tasks.filter((t) => t.done || t.cancelled)
  const error = work.data?.error
  const readAt = work.data?.fetched_at

  return (
    <Section id="work" title="Work">
      {work.error && !work.data ? (
        <Alert variant="destructive"><AlertDescription>{work.error.message}</AlertDescription></Alert>
      ) : !work.data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-4">
          {error && (
            <Alert variant="warning">
              <AlertTitle>Could not read Bench</AlertTitle>
              <AlertDescription>
                {error}
                {readAt && <> Showing what was read at {clock(readAt)}.</>}
              </AlertDescription>
            </Alert>
          )}
          {tasks.length === 0 && !error && !readAt && (
            <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Spinner aria-label="Reading Bench" />
              Reading Bench…
            </p>
          )}
          {tasks.length === 0 && !error && readAt && (
            <EmptyNote>
              No Bench tasks are tagged with this {noun} yet. Add <code className="bg-muted px-1 font-mono text-xs">[lead:: {slug}]</code> to a task in Bench to link it.
            </EmptyNote>
          )}
          {open.length > 0 && (
            <ul className={TIGHT}>
              {open.map((t) => <TaskLine key={t.task_key} task={t} finished={false} />)}
            </ul>
          )}
          {done.length > 0 && (
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="m-0 text-sm font-medium text-muted-foreground">Done</h3>
              <ul className={TIGHT}>
                {done.map((t) => <TaskLine key={t.task_key} task={t} finished />)}
              </ul>
            </div>
          )}
        </div>
      )}
    </Section>
  )
}
