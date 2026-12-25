import { useState } from "react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleSlashIcon,
  PencilIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { Badge } from "@gitbud/ui/badge";
import { Button } from "@gitbud/ui/button";
import { Checkbox } from "@gitbud/ui/checkbox";
import { Input } from "@gitbud/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { isValidPattern, type Rule, type RuleInput } from "@/lib/gitignoreDoc";
import type { RuleMatches } from "@/lib/types";

function IconAction({
  label,
  icon: Icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: typeof PencilIcon;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="iconSm"
          variant="ghost"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Matches({ rule, matches }: { rule: Rule; matches: RuleMatches | undefined }) {
  if (!rule.enabled) return <span className="text-xs text-muted-foreground">Disabled</span>;
  if (!matches) return <span className="text-xs text-muted-foreground">Checking…</span>;
  if (matches.count === 0 && matches.tracked.length === 0) {
    return (
      <span className="flex items-center gap-1 text-xs text-caution">
        <CircleSlashIcon className="size-3.5" />
        Matches nothing
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost">
          {matches.count} {matches.count === 1 ? "match" : "matches"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-72 w-96 overflow-auto p-3">
        <ul className="font-mono text-xs">
          {matches.paths.map((path) => (
            <li key={path} className="truncate">
              {path}
            </li>
          ))}
        </ul>
        {matches.count > matches.paths.length && (
          <p className="pt-1 text-xs text-muted-foreground">
            and {matches.count - matches.paths.length} more
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

interface RuleRowProps {
  rule: Rule;
  matches: RuleMatches | undefined;
  first: boolean;
  last: boolean;
  busy: boolean;
  onToggle: () => void;
  onUpdate: (input: RuleInput) => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  onUntrack: (paths: string[]) => void;
}

export function RuleRow({
  rule,
  matches,
  first,
  last,
  busy,
  onToggle,
  onUpdate,
  onDelete,
  onMove,
  onUntrack,
}: RuleRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const tracked = rule.enabled ? (matches?.tracked ?? []) : [];

  const save = () => {
    if (draft === null || !isValidPattern(draft)) return;
    onUpdate({ pattern: draft, negated: rule.negated });
    setDraft(null);
  };

  return (
    <li className="flex min-h-10 items-center gap-2 border-b border-border px-3 py-1 last:border-b-0">
      <Tooltip>
        <TooltipTrigger asChild>
          <Checkbox
            aria-label={`Use rule ${rule.pattern}`}
            checked={rule.enabled}
            disabled={busy}
            onCheckedChange={onToggle}
          />
        </TooltipTrigger>
        <TooltipContent>{rule.enabled ? "Disable (comment out)" : "Enable"}</TooltipContent>
      </Tooltip>
      {draft === null ? (
        <code
          className={cn(
            "min-w-0 truncate font-mono text-xs",
            !rule.enabled && "text-muted-foreground line-through",
          )}
        >
          {rule.pattern}
        </code>
      ) : (
        <Input
          autoFocus
          aria-label="Pattern"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setDraft(null);
          }}
          onBlur={() => setDraft(null)}
          className="w-64 font-mono"
        />
      )}
      {rule.negated && <Badge variant="outline">Negated: keeps files</Badge>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {tracked.length > 0 && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onUntrack(tracked)}>
            <TriangleAlertIcon className="text-warning" />
            <span className="text-warning">{tracked.length} tracked</span>
          </Button>
        )}
        <Matches rule={rule} matches={matches} />
        <IconAction
          label="Move up"
          icon={ChevronUpIcon}
          disabled={busy || first}
          onClick={() => onMove(-1)}
        />
        <IconAction
          label="Move down"
          icon={ChevronDownIcon}
          disabled={busy || last}
          onClick={() => onMove(1)}
        />
        <IconAction
          label="Edit"
          icon={PencilIcon}
          disabled={busy}
          onClick={() => setDraft(rule.pattern)}
        />
        <IconAction label="Delete" icon={Trash2Icon} disabled={busy} onClick={onDelete} />
      </div>
    </li>
  );
}
