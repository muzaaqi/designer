import type { MouseEvent } from 'react'

/** Returns 2-letter uppercase initials for designer avatar fallbacks. */
export function getExploreInitials(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length === 0 || !parts[0]) return 'RD'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0].charAt(0)}${parts[1]?.charAt(0) ?? ''}`.toUpperCase()
}

/** Navigates via TanStack Router on unmodified left-click while preserving native `<a href>` semantics. */
export function navigateExploreHref(
  router: { navigate: (options: { href: string }) => unknown },
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
): void {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey
  ) {
    return
  }
  event.preventDefault()
  void router.navigate({ href })
}
