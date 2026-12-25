import { Button } from "@gitbud/ui/button";
import { cn } from "@gitbud/ui/utils";
import type { Pick, ResultBlock } from "@/lib/merge3";

export const PICK_LABELS = {
  ours: "Mine",
  theirs: "Theirs",
  both: "Both",
  neither: "Neither",
  base: "Base",
} satisfies Record<Pick, string>;

export const PICKS: Pick[] = ["ours", "theirs", "both", "neither", "base"];

function Column({ label, text, tone }: { label: string; text: string; tone: string }) {
  return (
    <div className="min-w-0">
      <div className={cn("mb-1 text-[11px] font-medium", tone)}>{label}</div>
      <pre className="max-h-40 overflow-auto rounded-sm bg-muted/40 p-1.5 font-mono text-xs break-all whitespace-pre-wrap">
        {text === "" ? "(empty)" : text.replace(/\r?\n$/, "")}
      </pre>
    </div>
  );
}

interface MergeBlockViewProps {
  number: number;
  block: ResultBlock;
  onPick: (pick: Pick) => void;
}

export function MergeBlockView({ number, block, onPick }: MergeBlockViewProps) {
  const resolved = block.resolution !== null;
  return (
    <div className={cn("border-b border-border p-2", !resolved && "bg-destructive/5")}>
      <div className="mb-1.5 flex items-center gap-2 text-xs">
        <span className="text-muted-foreground">Conflict {number}</span>
        <span className={cn("font-medium", resolved ? "text-positive" : "text-destructive")}>
          {resolved ? "resolved" : "unresolved, pick one"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Column label="Base" text={block.base} tone="text-muted-foreground" />
        <Column label="Mine" text={block.ours} tone="text-positive" />
        <Column label="Theirs" text={block.theirs} tone="text-caution" />
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {PICKS.map((pick) => (
          <Button
            key={pick}
            size="sm"
            variant={block.resolution === pick ? "default" : "secondary"}
            aria-pressed={block.resolution === pick}
            onClick={() => onPick(pick)}
          >
            {PICK_LABELS[pick]}
          </Button>
        ))}
      </div>
    </div>
  );
}
