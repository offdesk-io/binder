import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/* tailwind-merge knows Tailwind's stock scale names only. Unknown, a Tenon
 * text style such as `text-body-sm` reads as a colour and is dropped beside
 * `text-muted-foreground`. These are the names theme/tenon-tailwind.css adds. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['2xs', 'md', 'title', 'heading-1', 'heading-2', 'heading-3', 'heading-4', 'heading-5', 'heading-6', 'body', 'body-sm', 'label', 'tag', 'overline-sm', 'stat', 'overline', 'caption', 'code'],
      radius: ['default'],
      shadow: ['raised', 'overlay', 'popover', 'modal'],
    },
  },
})

/** Joins class names, and lets a later Tailwind class win over an earlier one of the same kind. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
