import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

import {
  getTooltipInstant,
  markTooltipClosed,
  subscribeTooltipProximity,
} from "../../lib/tooltip-proximity";
import { cn } from "../../lib/utils";

/// A tooltip opens after the pointer rests on its trigger for this long, so one never pops up
/// while the pointer is only passing by.
const TOOLTIP_DELAY_MS = 500;

/// Radix would let the next tooltip open at once anywhere for a while after one closed. We decide
/// that ourselves, by distance, so its own window is off.
function TooltipProvider({
  delayDuration = TOOLTIP_DELAY_MS,
  skipDelayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

/// Opens at once when it is close to the tooltip that closed last (see `tooltip-proximity`).
function Tooltip({
  delayDuration,
  // A tooltip is only a label: it closes as soon as the pointer leaves its trigger. Radix keeps it
  // open while the pointer crosses onto it, which also blocks the next trigger beside it from
  // opening in the meantime.
  disableHoverableContent = true,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  const instant = React.useSyncExternalStore(
    subscribeTooltipProximity,
    getTooltipInstant,
    () => false,
  );
  return (
    <TooltipPrimitive.Root
      delayDuration={delayDuration ?? (instant ? 0 : undefined)}
      disableHoverableContent={disableHoverableContent}
      onOpenChange={(open) => {
        if (!open) markTooltipClosed();
        onOpenChange?.(open);
      }}
      {...props}
    />
  );
}
const TooltipTrigger = TooltipPrimitive.Trigger;

function TooltipContent({
  className,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 max-w-[250px] rounded-md border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-popover outline-none",
          "data-[state=delayed-open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=delayed-open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=delayed-open]:zoom-in-95",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
