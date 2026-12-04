import { sectorLabel } from '../lib/sectors'

/** An organisation's sector as a label: small, bold, uppercase, in the muted text colour, named for people. Nothing when empty. */
export function SectorLabel({ sector }: { sector: string | null | undefined }) {
  const s = sector?.trim()
  if (!s) return null
  return <span className="tn-custom-sector">{sectorLabel(s)}</span>
}
