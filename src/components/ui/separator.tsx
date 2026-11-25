"use client"

import { Separator as SeparatorPrimitive } from "@base-ui/react/separator"
import { cn } from "cn"

function Separator({
  className,
  orientation = "horizontal",
  tone = "default",
  ...props
}: SeparatorPrimitive.Props & { tone?: "default" | "dark" }) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={cn(
        "shrink-0 data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
        tone === "dark" ? "bg-white/10" : "bg-border",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
