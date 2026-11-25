import { ArrowRightIcon } from 'lucide-react'
import { cn } from 'cn'

interface SectionHeadProps {
  eyebrow?: string
  title: string
  description?: string
  actionLabel?: string
  actionHref?: string
  centered?: boolean
}

export function SectionHead({
  eyebrow,
  title,
  description,
  actionLabel,
  actionHref,
  centered = false,
}: SectionHeadProps) {
  return (
    <div
      className={cn(
        'mb-10 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between',
        centered && 'sm:flex-col sm:items-center sm:text-center',
      )}
    >
      <div className={cn(centered && 'mx-auto max-w-lg')}>
        {eyebrow && (
          <p className="mb-2.5 text-[10px] font-bold tracking-[0.17em] text-terracotta uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="font-serif-editorial text-3xl leading-[1.13] font-normal tracking-[-0.015em] text-foreground sm:text-4xl lg:text-[46px]">
          {title}
        </h2>
        {description && (
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>

      {actionLabel && actionHref && !centered && (
        <a
          href={actionHref}
          className="inline-flex w-fit items-center gap-2 border-b border-foreground pb-1 text-xs font-bold whitespace-nowrap text-foreground transition-opacity hover:opacity-75"
        >
          {actionLabel}
          <ArrowRightIcon className="size-4" />
        </a>
      )}
    </div>
  )
}
