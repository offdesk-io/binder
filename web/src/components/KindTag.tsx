import { ToneBadge } from '@/components/ui/tone-badge'
import type { Kind } from '../api/types'
import { KIND_LABEL, KIND_TONE } from '../lib/kinds'

export function KindTag({ kind }: { kind: Kind }) {
  return <ToneBadge variant={KIND_TONE[kind]}>{KIND_LABEL[kind]}</ToneBadge>
}
