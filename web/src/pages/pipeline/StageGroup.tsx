import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../../app/session'
import type { Org } from '../../api/types'
import { ColourDot } from '../../components/ColourTag'
import { NextStep } from '../../components/OrgCard'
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
    <Link to={`/o/${o.slug}`} data-org-open={o.slug} onClick={(e) => openInPlace(e, () => onOpen(o))}>{o.name}</Link>
  )
  return (
    <tbody>
      <tr className="tn-custom-stage-head">
        <th colSpan={columns} scope="rowgroup">
          <button type="button" className="tn-custom-stage-toggle" aria-expanded={open}
            aria-disabled={forceOpen ? 'true' : undefined} data-org-stage={status} data-org-stage-kind={kind} onClick={toggle}>
            <span className="tn-custom-stage-chevron" aria-hidden="true" />
            <ColourDot colour={stageColour(status)} />
            <span className="tn-custom-stage-name">{label(status)}</span>
            <span className="tn-custom-stage-figures" aria-hidden="true">
              {count}{total > 0 && <> · {moneyShort(total)}</>}
            </span>
            <span className="tn-custom-sr-only">
              , {count} {count === 1 ? noun : `${noun}s`}{total > 0 && `, ${moneyShort(total)}`}
              {forceOpen && ' (showing all while filtering)'}
            </span>
          </button>
        </th>
      </tr>
      {open && orgs.map((o) =>
        kind === 'referrer' ? (
          phone ? (
            <tr key={o.id}>
              <td className="tn-custom-stage-item">
                <div className="tn-custom-stage-line">{name(o)} <span className="tn-custom-muted">{o.works_at}</span></div>
                <div className="tn-custom-stage-line tn-custom-stage-sub">
                  {[
                    o.introduced.length > 0 && <span key="introduced">{o.introduced.length} introduced</span>,
                    o.next_step && <NextStep key="step" org={o} />,
                    <span key="owner">{ownerName(owners, o.owner_email)}</span>,
                    o.last_contact && <span key="last">{ago(o.last_contact)}</span>,
                  ]}
                </div>
              </td>
            </tr>
          ) : (
            <tr key={o.id}>
              <td>{name(o)}</td>
              <td className="tn-custom-stage-step">{o.works_at}</td>
              <td data-numeric className="tn-numeric">{o.introduced.length}</td>
              <td className="tn-custom-stage-step"><NextStep org={o} /></td>
              <td>{ownerName(owners, o.owner_email)}</td>
              <td>{ago(o.last_contact)}</td>
            </tr>
          )
        ) : phone ? (
          <tr key={o.id}>
            <td className="tn-custom-stage-item">
              <div className="tn-custom-stage-line">{name(o)} <SectorLabel sector={o.sector} /></div>
              <div className="tn-custom-stage-line tn-custom-stage-sub">
                {[
                  firstLine(o.summary) && <span key="summary">{firstLine(o.summary)}</span>,
                  o.value_estimate != null && <span key="value">{money(o.value_estimate)}</span>,
                  <span key="owner">{ownerName(owners, o.owner_email)}</span>,
                ]}
              </div>
            </td>
          </tr>
        ) : (
          <tr key={o.id}>
            <td>{name(o)}</td>
            <td><SectorLabel sector={o.sector} /></td>
            <td className="tn-custom-stage-step">
              {firstLine(o.summary)}
            </td>
            <td data-numeric className="tn-numeric">{money(o.value_estimate)}</td>
            <td>{ownerName(owners, o.owner_email)}</td>
            <td>{ago(o.last_contact)}</td>
          </tr>
        ),
      )}
    </tbody>
  )
}
