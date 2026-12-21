/** A text link inside a panel or list: the page's text colour, underlined on hover and focus. */
export const LINK = 'font-medium text-foreground underline-offset-4 hover:underline focus-visible:underline'

/** A page's stack of blocks. */
export const STACK = 'flex flex-col gap-4'
/** Buttons and tags in a row that wraps. */
export const CLUSTER = 'flex flex-wrap items-center gap-2'
/** A page's title row: the name and its tags at the start, the actions at the end. */
export const TOOLBAR = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2'
/** A page's own title, a size under the theme's largest. */
export const PAGE_TITLE = 'm-0 min-w-0 font-heading text-xl font-medium [overflow-wrap:anywhere]'
/** A main column and a side column; one column on a phone. Each child sets its own span. */
export const SPLIT = 'grid items-start gap-4 lg:grid-cols-3'
export const MAIN_COL = 'flex min-w-0 flex-col gap-4 lg:col-span-2'
export const SIDE_COL = 'flex min-w-0 flex-col gap-4'
/** Small muted text: captions, dates, who did it. */
export const CAPTION = 'text-xs text-muted-foreground'
