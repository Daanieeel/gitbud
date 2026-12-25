import {
  CheckCircle2Icon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleSlashIcon,
  XCircleIcon,
} from "lucide-react";
import { cn } from "@gitbud/ui/utils";
import { isFailed } from "@/lib/ciLog";
import { firstMatch } from "@/lib/utils";

type State = "passed" | "failed" | "skipped" | "running" | "waiting";

const ICONS = {
  passed: { icon: CheckCircle2Icon, className: "text-positive", label: "Passed" },
  failed: { icon: XCircleIcon, className: "text-destructive", label: "Failed" },
  skipped: { icon: CircleSlashIcon, className: "text-muted-foreground", label: "Skipped" },
  running: { icon: CircleDotDashedIcon, className: "text-caution animate-pulse", label: "Running" },
  waiting: { icon: CircleDashedIcon, className: "text-muted-foreground", label: "Waiting" },
} satisfies Record<State, { icon: typeof CircleSlashIcon; className: string; label: string }>;

export function stateOf(status: string, conclusion: string | null): State {
  return (
    firstMatch<State>([
      [status === "in_progress", "running"],
      [status !== "completed", "waiting"],
      [conclusion === "success" || conclusion === "neutral", "passed"],
      [isFailed(conclusion) || conclusion === "action_required", "failed"],
    ]) ?? "skipped"
  );
}

/** The status icon of a job or step. */
export function StateIcon({
  status,
  conclusion,
  className,
}: {
  status: string;
  conclusion: string | null;
  className?: string;
}) {
  const { icon: Icon, className: tone, label } = ICONS[stateOf(status, conclusion)];
  return <Icon aria-label={label} className={cn("size-3.5 shrink-0", tone, className)} />;
}

export function stateLabel(status: string, conclusion: string | null): string {
  return ICONS[stateOf(status, conclusion)].label;
}
