import { Badge } from '@/components/ui/badge'
import type { Kind } from '../api/types'
import { KIND_LABEL, KIND_TONE } from '../lib/kinds'

export function KindTag({ kind }: { kind: Kind }) {
  return <Badge variant={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Badge>
}
