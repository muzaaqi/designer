import { cn } from 'cn'

interface BrandLogoProps {
  light?: boolean
  className?: string
}

export function BrandLogo({ light = false, className }: BrandLogoProps) {
  return (
    <a
      href="#top"
      aria-label="Ruang Desain"
      className={cn(
        'inline-flex items-center gap-2.5 text-[11px] leading-[1.05] tracking-[0.05em] uppercase',
        light ? 'text-white' : 'text-navy dark:text-white',
        className,
      )}
    >
      <span className="relative flex h-[31px] w-[31px] items-end gap-[2px]" aria-hidden="true">
        <span className="block h-[18px] w-[8px] border-2 border-b-0 border-terracotta" />
        <span className="block h-[28px] w-[8px] border-2 border-b-0 border-beige" />
        <span className="block h-[22px] w-[8px] border-2 border-b-0 border-terracotta" />
      </span>
      <span>
        Ruang
        <br />
        <b className="text-[15px] tracking-[0.1em]">Desain</b>
      </span>
    </a>
  )
}
