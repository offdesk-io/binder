import { useTheme } from '@/components/theme-provider'

/** Whether one of the OFFDESK themes is on, for what CSS alone cannot change. */
export function useOffdesk(): boolean {
  const { theme } = useTheme()
  return theme === 'offdesk' || theme === 'offdesk-dark'
}
