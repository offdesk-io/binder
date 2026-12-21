import type { ReactNode } from 'react'
import { Table, TableHead as Head, TableHeader, TableRow } from '@/components/ui/table'

export interface Head {
  name: string
  numeric?: boolean
}

/** The columns of a table of companies: leads on the Pipeline, and partners. */
export const COMPANY_HEADS: Head[] = [
  { name: 'Name' }, { name: 'Sector' }, { name: 'Summary' }, { name: 'Value', numeric: true }, { name: 'Handled by' },
  { name: 'Last contact' },
]

/** The columns of the referrers' table: a referrer is a person. */
export const REFERRER_HEADS: Head[] = [
  { name: 'Name' }, { name: 'Works at' }, { name: 'Introduced', numeric: true }, { name: 'Next step' },
  { name: 'Handled by' }, { name: 'Last contact' },
]

export function TableHead({ heads }: { heads: Head[] }) {
  return (
    <TableHeader>
      <TableRow className="hover:bg-transparent">
        {heads.map((h) => (
          <Head key={h.name} scope="col" data-numeric={h.numeric ? true : undefined} className={h.numeric ? 'text-right' : undefined}>
            {h.name}
          </Head>
        ))}
      </TableRow>
    </TableHeader>
  )
}

/** A table of organisations by stage, one StageGroup per stage, under its column heads. A phone has no heads: each
 * organisation is one cell on two lines. */
export function StageTable({ label, heads, children }: { label: string; heads?: Head[]; children: ReactNode }) {
  return (
    <Table aria-label={label} className="tn-custom-pipeline-table">
      {heads && <TableHead heads={heads} />}
      {children}
    </Table>
  )
}
