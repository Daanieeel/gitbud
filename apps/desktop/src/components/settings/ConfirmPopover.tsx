import { useState } from "react";
import { Button } from "@gitbud/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";

interface ConfirmPopoverProps {
  /** What is about to happen. */
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** For an icon-only trigger. */
  tooltip?: string;
  /** The trigger button. */
  children: React.ReactNode;
}

/** A second click before anything that can't be taken back. */
export function ConfirmPopover({
  text,
  confirmLabel,
  onConfirm,
  tooltip,
  children,
}: ConfirmPopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>{tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      )}
      <PopoverContent align="end" className="w-64 space-y-2 p-3">
        <p className="text-sm">{text}</p>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
