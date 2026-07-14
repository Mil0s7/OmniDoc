import * as React from "react";
import { cn } from "@/lib/utils";

function Badge({ className, variant, ...props }: React.ComponentProps<"div"> & { variant?: "default" | "secondary" | "destructive" | "outline" }) {
  return (
    <div
      data-slot="badge"
      className={cn(
        "inline-flex items-center justify-center rounded-md border px-2 py-0.5 text-xs font-medium w-fit whitespace-nowrap shrink-[0] [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive size-none transition-[color,box-shadow] leading-none dark:border-neutral-800",
        variant === "default" && "border-transparent bg-primary text-primary-foreground",
        variant === "secondary" && "border-transparent bg-secondary text-secondary-foreground",
        variant === "destructive" && "border-transparent bg-destructive text-white focus-visible:ring-neutral-200/20 dark:focus-visible:ring-neutral-800/40 dark:text-neutral-50",
        variant === "outline" && "text-foreground",
        className
      )}
      {...props}
    />
  );
}

export { Badge };
