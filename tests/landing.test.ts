import { describe, expect, it } from 'bun:test'
import { buttonVariants } from '@/components/ui/button'
import { badgeVariants } from '@/components/ui/badge'
import { getThemeScript } from '@/components/theme-provider'

describe('Task 1: Design System Primitives & ThemeProvider', () => {
  it('buttonVariants exposes beige and navy-outline brand variants', () => {
    const beigeClasses = buttonVariants({ variant: 'beige', size: 'lg' })
    expect(beigeClasses).toContain('bg-beige')
    expect(beigeClasses).toContain('text-beige-foreground')

    const navyOutlineClasses = buttonVariants({ variant: 'navy-outline' })
    expect(navyOutlineClasses).toContain('border-primary')
    expect(navyOutlineClasses).toContain('text-primary')
  })

  it('badgeVariants exposes editorial variant for hero kicker', () => {
    const editorialClasses = badgeVariants({ variant: 'editorial' })
    expect(editorialClasses).toContain('text-beige')
  })

  it('getThemeScript safely serializes storage key and escapes closing script tags', () => {
    const script = getThemeScript('ruang-desain-theme</script>', 'system')
    expect(script).not.toContain('</script>')
    expect(script).toContain('prefers-color-scheme: dark')
  })
})
