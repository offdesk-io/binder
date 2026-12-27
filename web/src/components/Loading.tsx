import { Spinner } from '@tiagopedras/tenon/react'

export function Loading() {
  return (
    <div className="flex justify-center p-6">
      <Spinner size="lg" className="text-muted-foreground" />
    </div>
  )
}
