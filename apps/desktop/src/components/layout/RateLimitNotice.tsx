import { useEffect, useState } from "react";
import { GaugeIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { firstMatch } from "@/lib/utils";
import { listenForRateLimit, useRateLimitStore } from "@/store/useRateLimitStore";

/** A small notice while GitHub polling is paused or slowed down; renders nothing otherwise. */
export function RateLimitNotice({ iconOnly }: { iconOnly?: boolean }) {
  const pausedUntil = useRateLimitStore((s) => s.pausedUntil);
  const lowUntil = useRateLimitStore((s) => s.lowUntil);
  const [now, setNow] = useState(() => Date.now());

  useEffect(listenForRateLimit, []);
  // Re-renders when the current state runs out, so the notice doesn't outlive it.
  useEffect(() => {
    setNow(Date.now());
    const ends = [pausedUntil, lowUntil].filter((t): t is number => t !== null && t > Date.now());
    if (ends.length === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(...ends) - Date.now() + 100);
    return () => clearTimeout(timer);
  }, [pausedUntil, lowUntil, now]);

  const paused = pausedUntil !== null && pausedUntil > now;
  const low = lowUntil !== null && lowUntil > now;
  if (!paused && !low) return null;

  const time = new Date((paused ? pausedUntil : lowUntil) ?? now).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const label = firstMatch([
    [paused, "GitHub paused"],
    [low, "GitHub quota low"],
  ]);
  const explanation = firstMatch([
    [paused, `GitHub rate limit reached. Background refresh resumes at ${time}.`],
    [low, `The GitHub rate limit is nearly used up. Refreshing slowly until ${time}.`],
  ]);

  return (
    <div className={iconOnly ? "flex justify-center p-1.5 pt-0" : "px-2 pb-1.5"}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            aria-label={label ?? undefined}
            className="inline-flex items-center gap-1 rounded-md bg-caution/10 px-2 py-1 text-xs text-caution"
          >
            <GaugeIcon className="size-3.5" />
            {!iconOnly && label}
          </span>
        </TooltipTrigger>
        <TooltipContent>{explanation}</TooltipContent>
      </Tooltip>
    </div>
  );
}
