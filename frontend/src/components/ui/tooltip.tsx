"use client";

import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

export function TooltipProvider({
  delayDuration = 200,
  children,
}: {
  delayDuration?: number;
  children: React.ReactNode;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={delayDuration}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export const TooltipTrigger = TooltipPrimitive.Trigger;
export const TooltipContent = TooltipPrimitive.Content;

export function Tooltip({
  children,
  content,
  side = "top",
  align = "center",
}: {
  children?: React.ReactNode;
  content?: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "center" | "start" | "end";
}) {
  // Check if children use TooltipTrigger/TooltipContent pattern
  const hasParts = React.Children.toArray(children).some(
    (c) => React.isValidElement(c) && (c.type === TooltipTrigger || c.type === TooltipContent)
  );

  if (hasParts) {
    return (
      <TooltipPrimitive.Root delayDuration={200}>
        {children}
        <TooltipPrimitive.Portal>
          {React.Children.toArray(children).map((child, i) => {
            if (React.isValidElement(child) && child.type === TooltipContent) {
              const props = child.props as Record<string, unknown> | undefined;
              return (
                <TooltipPrimitive.Content
                  key={i}
                  side={side}
                  align={align}
                  sideOffset={8}
                  className={cn(
                    "z-50 animate-in fade-in-0 zoom-in-95 rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md",
                    typeof props?.className === "string" ? props.className : ""
                  )}
                >
                  {props?.children as React.ReactNode}
                  <TooltipPrimitive.Arrow className="fill-foreground" />
                </TooltipPrimitive.Content>
              );
            }
            return child;
          })}
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    );
  }

  // Simple API: children is trigger, content is prop
  return (
    <TooltipPrimitive.Root delayDuration={200}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={8}
          className="z-50 animate-in fade-in-0 zoom-in-95 rounded-md bg-foreground px-3 py-1.5 text-xs text-background shadow-md"
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-foreground" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
