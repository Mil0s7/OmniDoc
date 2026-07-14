import * as React from "react";
import { cn } from "@/lib/utils";

function ScrollArea({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="scroll-area"
      className={cn("relative flex h-full w-full flex-col", className)}
      {...props}
    >
      <div className="relative flex-1 overflow-auto">{children}</div>
    </div>
  );
}

export { ScrollArea };
