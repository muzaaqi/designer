import { cva } from "class-variance-authority"
import type { VariantProps } from "class-variance-authority"
import { cn } from "cn"

const skeletonVariants = cva("animate-pulse", {
  variants: {
    shape: {
      default: "rounded-md",
      circle: "rounded-full",
      arch: "rounded-tl-arch-sm md:rounded-tl-arch",
    },
    surface: {
      default: "bg-muted",
      dark: "bg-white/10",
    },
  },
  defaultVariants: {
    shape: "default",
    surface: "default",
  },
})

function Skeleton({
  className,
  shape = "default",
  surface = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof skeletonVariants>) {
  return (
    <div
      data-slot="skeleton"
      className={cn(skeletonVariants({ shape, surface }), className)}
      {...props}
    />
  )
}

export { Skeleton, skeletonVariants }
