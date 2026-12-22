import { Spinner } from '@/components/ui/spinner'

export function Loading() {
  return (
    <div className="flex justify-center p-6">
      <Spinner className="size-5 text-muted-foreground" aria-label="Loading" />
    </div>
  )
}
