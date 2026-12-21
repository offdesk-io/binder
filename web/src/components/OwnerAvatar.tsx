import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { useSession } from '../app/session'
import { ownerInitials, ownerName } from '../lib/owners'

/** Whoever handles a record, as their initials in a small round avatar, named in full on hover. Nothing when no one
 * does. `chip` is the plain filled circle a card uses; the default is the list's avatar with its hairline edge. */
export function OwnerAvatar({ email, chip, className }: { email: string | null | undefined; chip?: boolean; className?: string }) {
  const { owners } = useSession().meta
  if (!email) return null
  if (chip) {
    return (
      <span data-slot="avatar" title={`Handled by ${ownerName(owners, email)}`}
        className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium', className)}>
        {ownerInitials(owners, email)}
      </span>
    )
  }
  return (
    <Avatar className={cn('size-5 shrink-0', className)}>
      <AvatarFallback className="text-[10px] font-medium" title={`Handled by ${ownerName(owners, email)}`}>
        {ownerInitials(owners, email)}
      </AvatarFallback>
    </Avatar>
  )
}
