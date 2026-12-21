import { RiArrowDownSLine, RiArrowRightSLine } from '@remixicon/react'
import { useState, type ReactNode } from 'react'
import { TableBody, TableCell, TableRow } from '@/components/ui/table'
import { Link } from 'react-router-dom'
import { useSession } from '../../app/session'
import type { Org } from '../../api/types'
import { ColourDot } from '../../components/ColourTag'
import { NextStep } from '../../components/OrgCard'
import { OwnerAvatar } from '../../components/OwnerAvatar'
import { SectorLabel } from '../../components/SectorLabel'
import { stageColour } from '../../lib/colour'
import { ago, firstLine, label, money, moneyShort } from '../../lib/format'
import { ownerName } from '../../lib/owners'
import { openInPlace } from '../../lib/openInPlace'
import { FOLDED_BY_DEFAULT, type Stage } from '../../lib/pipeline'

/** Where a stage's fold is kept. A kind keeps two tables that share a stage name apart. */
const key = (status: string, kind?: string) => `binder.pipeline.fold.${kind ? `${kind}.` : ''}${status}`

function readOpen(status: string, kind?: string): boolean {
  try {
    const kept = localStorage.getItem(key(status, kind))
    if (kept === 'open') return true
    if (kept === 'closed') return false
  } catch {
    // Storage can be off (a private window); the default applies.
  }
  return !FOLDED_BY_DEFAULT.has(status)
}

function writeOpen(status: string, open: boolean, kind?: string) {
  try {
    localStorage.setItem(key(status, kind), open ? 'open' : 'closed')
  } catch {
    // The stage still folds, it just isn't remembered.
  }
}

interface StageGroupProps {
  stage: Stage
  /** The phone layout: each organisation one cell on two lines, under a table with no column heads. */
  phone: boolean
  /** How many columns the table has, for the heading row to span. */
  columns: number
  /** Show the rows whatever the fold says, as while the filter box has text; the stored choice is left alone. */
  forceOpen?: boolean
  onOpen: (org: Org) => void
  /** Set on a page with more than one table: partners or referrers. Referrers have their own columns (name, works
   * at, introduced, next step, handled by, last contact). */
  kind?: 'partner' | 'referrer'
}

/**
 * One stage of the Pipeline as a table row group: a heading row that folds the stage (kept per device; Lost and
 * Parked start folded), then a row per organisation when it is open.
 */
export function StageGroup({ stage, phone, columns, forceOpen = false, onOpen, kind }: StageGroupProps) {
  const { status, orgs, total } = stage
  const { owners } = useSession().meta
  const [kept, setKept] = useState(() => readOpen(status, kind))
  const open = forceOpen || kept
  const toggle = () => {
    // While filtering every stage is shown; the click does nothing and the stored choice is left alone.
    if (forceOpen) return
    setKept(!kept)
    writeOpen(status, !kept, kind)
  }
  const count = orgs.length
  const noun = kind ?? 'organisation'
  const name = (o: Org) => (
    <Link to={`/o/${o.slug}`} data-org-open={o.slug} onClick={(e) => openInPlace(e, () => onOpen(o))}
      className="font-medium text-foreground underline-offset-4 hover:text-foreground hover:underline">{o.name}</Link>
  )
  const owner = (o: Org) => (
    <span className="flex items-center gap-2"><OwnerAvatar email={o.owner_email} />{ownerName(owners, o.owner_email)}</span>
  )
  // On a phone each organisation is one cell: its name (and sector or workplace), then the rest small and muted. A
  // line of text (the summary) takes a line of its own, cut short; the short parts after it share one, a dot between.
  const sub = (lead: ReactNode, parts: ReactNode[]) => {
    const shown = parts.filter(Boolean)
    return (
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
        {lead}
        {shown.map((p, i) => (
          <span key={i} className={i > 0 ? "before:mr-1.5 before:content-['·']" : undefined}>{p}</span>
        ))}
      </div>
    )
  }
  const Chevron = open ? RiArrowDownSLine : RiArrowRightSLine
  return (
    <TableBody>
      <TableRow className="tn-custom-stage-head bg-muted/40 hover:bg-muted/40">
        <th colSpan={columns} scope="rowgroup" className="p-0 text-left font-normal">
          <button type="button" aria-expanded={open}
            aria-disabled={forceOpen ? 'true' : undefined} data-org-stage={status} data-org-stage-kind={kind} onClick={toggle}
            className="flex w-full cursor-pointer items-center gap-2 px-2 py-2 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/30 aria-disabled:cursor-default">
            <Chevron aria-hidden="true" className="size-4 shrink-0" />
            <ColourDot colour={stageColour(status)} />
            <span className="tn-custom-stage-name">{label(status)}</span>
            <span className="text-xs font-normal text-muted-foreground tabular-nums" aria-hidden="true">
              {count}{total > 0 && <> · {moneyShort(total)}</>}
            </span>
            <span className="tn-custom-sr-only">
              , {count} {count === 1 ? noun : `${noun}s`}{total > 0 && `, ${moneyShort(total)}`}
              {forceOpen && ' (showing all while filtering)'}
            </span>
          </button>
        </th>
      </TableRow>
      {open && orgs.map((o) =>
        kind === 'referrer' ? (
          phone ? (
            <TableRow key={o.id}>
              <TableCell className="whitespace-normal">
                <div className="flex flex-wrap items-baseline gap-x-2">{name(o)} <span className="text-muted-foreground">{o.works_at}</span></div>
                {sub(null, [
                  o.introduced.length > 0 && `${o.introduced.length} introduced`,
                  o.next_step && <NextStep org={o} />,
                  ownerName(owners, o.owner_email),
                  o.last_contact && ago(o.last_contact),
                ])}
              </TableCell>
            </TableRow>
          ) : (
            <TableRow key={o.id}>
              <TableCell className="whitespace-normal">{name(o)}</TableCell>
              <TableCell>{o.works_at}</TableCell>
              <TableCell data-numeric className="text-right tabular-nums">{o.introduced.length}</TableCell>
              <TableCell className="whitespace-normal"><NextStep org={o} /></TableCell>
              <TableCell>{owner(o)}</TableCell>
              <TableCell className="text-muted-foreground">{ago(o.last_contact)}</TableCell>
            </TableRow>
          )
        ) : phone ? (
          <TableRow key={o.id}>
            <TableCell className="whitespace-normal">
              <div className="flex flex-wrap items-baseline gap-x-2">{name(o)} <SectorLabel sector={o.sector} /></div>
              {sub(
                firstLine(o.summary) && <span className="w-full truncate">{firstLine(o.summary)}</span>,
                [o.value_estimate != null && money(o.value_estimate), ownerName(owners, o.owner_email)],
              )}
            </TableCell>
          </TableRow>
        ) : (
          <TableRow key={o.id}>
            <TableCell className="whitespace-normal">{name(o)}</TableCell>
            <TableCell><SectorLabel sector={o.sector} /></TableCell>
            <TableCell className="max-w-80 truncate text-muted-foreground">{firstLine(o.summary)}</TableCell>
            <TableCell data-numeric className="text-right tabular-nums">{money(o.value_estimate)}</TableCell>
            <TableCell>{owner(o)}</TableCell>
            <TableCell className="text-muted-foreground">{ago(o.last_contact)}</TableCell>
          </TableRow>
        ),
      )}
    </TableBody>
  )
}
