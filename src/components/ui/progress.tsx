import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/lib/utils";

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root>
>(({ className, value, max, ...props }, ref) => {
  const limit = typeof max === "number" && Number.isFinite(max) && max > 0 ? max : 100;
  const current = typeof value === "number" && Number.isFinite(value)
    ? Math.min(limit, Math.max(0, value))
    : null;

  return (
    <ProgressPrimitive.Root
      ref={ref}
      aria-label="Progresso"
      className={cn("relative h-2.5 w-full overflow-hidden rounded-full bg-secondary", className)}
      max={limit}
      value={current}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn("h-full rounded-full bg-primary-text", current === null
          ? "progress-wait w-1/3"
          : "w-full origin-left motion-safe:transition-transform motion-safe:duration-200")}
        style={current === null ? undefined : { transform: `scaleX(${current / limit})` }}
      />
    </ProgressPrimitive.Root>
  );
});
Progress.displayName = ProgressPrimitive.Root.displayName;

export { Progress };
