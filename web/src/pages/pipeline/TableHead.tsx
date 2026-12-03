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
    <thead>
      <tr>
        {heads.map((h) => (
          <th key={h.name} scope="col" data-numeric={h.numeric ? true : undefined}>{h.name}</th>
        ))}
      </tr>
    </thead>
  )
}
