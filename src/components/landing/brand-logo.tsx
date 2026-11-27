import { cn } from 'cn'

interface BrandLogoProps {
  light?: boolean
  href?: string
  className?: string
}

export function BrandLogo({
  light = false,
  href = '#top',
  className,
}: BrandLogoProps) {
  return (
    <a
      href={href}
      aria-label="Ruang Desain"
      className={cn(
        'inline-flex items-center gap-2.5 text-xs leading-none tracking-wider uppercase',
        light ? 'text-white' : 'text-navy dark:text-white',
        className,
      )}
    >
      <span
        className="relative flex h-7.75 w-7.75 items-end gap-0.5"
        aria-hidden="true"
      >
        <span className="block h-4.5 w-2 border-2 border-b-0 border-terracotta" />
        <span className="block h-7 w-2 border-2 border-b-0 border-beige" />
        <span className="block h-5.5 w-2 border-2 border-b-0 border-terracotta" />
      </span>
      <span>
        Ruang
        <br />
        <b className="text-sm tracking-widest">Desain</b>
      </span>
    </a>
  )
}
