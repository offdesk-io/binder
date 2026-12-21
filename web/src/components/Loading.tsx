import { Spinner } from '@/components/ui/spinner'

export function Loading() {
  return (
    <div className="tn-custom-loading">
      <Spinner className="size-5 text-muted-foreground" aria-label="Loading" />
    </div>
  )
}
