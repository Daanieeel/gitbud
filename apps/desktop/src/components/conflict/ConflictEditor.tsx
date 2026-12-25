import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Redo2Icon,
  RotateCcwIcon,
  Undo2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@gitbud/ui/button";
import { CheckboxGroup } from "@gitbud/ui/checkbox-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@gitbud/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { PICK_LABELS } from "@/components/changes/MergeBlockView";
import { ConflictSideChoice, needsSideChoice } from "@/components/changes/ConflictSideChoice";
import { useConflictDraft } from "@/hooks/useConflictDraft";
import { useHighlightLanguage } from "@/hooks/useHighlightLanguage";
import { layoutPanes, lineOfOffset, mapScroll, scrollAnchors } from "@/lib/conflictRows";
import type { Version } from "@/lib/conflictRows";
import {
  applyPick,
  buildRegions,
  hasConflictMarkers,
  parseConflictMarkers,
  unresolvedCount,
  type Pick,
} from "@/lib/merge3";
import { firstMatch } from "@/lib/utils";
import { ConflictPanes, type PanesHandle } from "./ConflictPanes";
import { ResultEditor, type ResultHandle } from "./ResultEditor";

/** Alt and a digit. `e.code` because macOS turns Alt digits into other characters. */
const PICK_KEYS = new Map<string, Pick>([
  ["Digit1", "ours"],
  ["Digit2", "theirs"],
  ["Digit3", "both"],
  ["Digit4", "neither"],
]);

const ACCEPT: Pick[] = ["ours", "theirs", "both", "neither"];

// Lines kept above a conflict when jumping to it.
const CONTEXT_ROWS = 3;

interface ConflictEditorProps {
  repoPath: string;
  path: string;
  /** Called after the file is marked resolved. */
  onResolved: () => void;
}

export function ConflictEditor({ repoPath, path, onResolved }: ConflictEditorProps) {
  const draft = useConflictDraft(repoPath, path);
  const { document, result, setResult, busy } = draft;
  const language = useHighlightLanguage(path);
  const [showBase, setShowBase] = useState(false);
  const [selected, setSelected] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const panes = useRef<PanesHandle>(null);
  const editor = useRef<ResultHandle>(null);

  const regions = useMemo(() => (document ? buildRegions(document) : []), [document]);
  const versions = useMemo<Version[]>(
    () => (showBase ? ["ours", "base", "theirs"] : ["ours", "theirs"]),
    [showBase],
  );
  const layout = useMemo(() => layoutPanes(regions, versions), [regions, versions]);
  const anchors = useMemo(() => (result ? scrollAnchors(layout, result) : []), [layout, result]);

  const total = result?.blocks.length ?? 0;
  const current = total === 0 ? null : Math.min(selected, total - 1);
  const left = result ? unresolvedCount(result) : 0;

  const jumpTo = (index: number) => {
    if (!result || total === 0) return;
    const next = (index + total) % total;
    setSelected(next);
    const block = result.blocks[next];
    const line = lineOfOffset(result.text, block.start);
    const row = layout.conflictRows[next] ?? mapScroll(anchors, line, 1);
    panes.current?.scrollToRow(Math.max(0, row - CONTEXT_ROWS));
    editor.current?.scrollToLine(Math.max(0, line - CONTEXT_ROWS));
  };

  // Start at the first conflict once the file has loaded.
  const loaded = result !== null;
  useEffect(() => {
    if (loaded) jumpTo(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const pick = (choice: Pick) => {
    if (result && current !== null) setResult(applyPick(result, current, choice));
  };

  const commit = (stage: boolean, confirmed: boolean) => {
    setConfirming(false);
    void draft.save(stage, confirmed).then(
      () => {
        toast.success(stage ? `Resolved ${path}` : `Saved ${path}, still conflicted`);
        if (stage) onResolved();
      },
      (e) => toast.error(String(e)),
    );
  };

  const unresolved = left > 0 || (result !== null && hasConflictMarkers(result.text));
  const requestSave = () => {
    if (!result || busy) return;
    if (unresolved || draft.overwritesEdits) setConfirming(true);
    else commit(true, false);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const picked = e.altKey && !mod ? PICK_KEYS.get(e.code) : undefined;
    const action = firstMatch<() => void>([
      [mod && key === "s", requestSave],
      [mod && key === "z" && e.shiftKey, draft.redo],
      [mod && key === "z", draft.undo],
      [mod && key === "y", draft.redo],
      [
        (e.altKey && e.key === "ArrowDown") || (e.key === "F7" && !e.shiftKey),
        () => jumpTo((current ?? 0) + 1),
      ],
      [
        (e.altKey && e.key === "ArrowUp") || (e.key === "F7" && e.shiftKey),
        () => jumpTo((current ?? 0) - 1),
      ],
      [picked !== undefined, () => picked && pick(picked)],
    ]);
    if (!action) return;
    e.preventDefault();
    action();
  };

  if (!document || !result) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
        {draft.error ?? "Loading…"}
      </div>
    );
  }

  if (needsSideChoice(document)) {
    return (
      <div className="min-h-0 flex-1">
        <ConflictSideChoice
          document={document}
          busy={busy}
          onChoose={(side) =>
            void draft.chooseSide(side).then(onResolved, (e) => toast.error(String(e)))
          }
        />
      </div>
    );
  }

  const history = [
    { label: "Undo", icon: Undo2Icon, run: draft.undo, disabled: !draft.canUndo },
    { label: "Redo", icon: Redo2Icon, run: draft.redo, disabled: !draft.canRedo },
    { label: "Start over", icon: RotateCcwIcon, run: draft.discard, disabled: !draft.dirty },
  ];
  const steps = [
    { label: "Previous conflict (Alt+Up)", icon: ChevronUpIcon, step: -1 },
    { label: "Next conflict (Alt+Down)", icon: ChevronDownIcon, step: 1 },
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" onKeyDown={handleKeyDown}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {steps.map(({ label, icon: Icon, step }) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="secondary"
                aria-label={label}
                disabled={total === 0}
                onClick={() => jumpTo((current ?? 0) + step)}
              >
                <Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
        <span className="text-xs text-muted-foreground tabular-nums">
          {current === null ? "No conflicts" : `Conflict ${current + 1} of ${total}`}
        </span>
        <span className={`text-xs font-medium ${left > 0 ? "text-destructive" : "text-positive"}`}>
          {left} unresolved
        </span>
        {ACCEPT.map((choice, i) => (
          <Tooltip key={choice}>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant={
                  current !== null && result.blocks[current].resolution === choice
                    ? "default"
                    : "secondary"
                }
                disabled={current === null}
                onClick={() => pick(choice)}
              >
                {PICK_LABELS[choice]}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{`Accept ${PICK_LABELS[choice].toLowerCase()} (Alt+${i + 1})`}</TooltipContent>
          </Tooltip>
        ))}
        <div className="flex-1" />
        <CheckboxGroup
          className="text-xs text-muted-foreground"
          checked={showBase}
          onCheckedChange={(checked) => setShowBase(checked === true)}
        >
          Show base
        </CheckboxGroup>
        {history.map(({ label, icon: Icon, run, disabled }) => (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Button
                size="iconSm"
                variant="ghost"
                aria-label={label}
                disabled={disabled}
                onClick={run}
              >
                <Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
        <Button size="sm" disabled={busy} onClick={requestSave}>
          <CheckIcon />
          Save and resolve
        </Button>
      </div>
      {draft.overwritesEdits && document.working !== null && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-caution">
          The file on disk holds edits of your own.
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setResult(parseConflictMarkers(document.working ?? ""))}
          >
            Continue from the file on disk
          </Button>
        </div>
      )}
      <ConflictPanes
        ref={panes}
        versions={versions}
        layout={layout}
        language={language}
        current={current}
        onSelectConflict={jumpTo}
        onScrollRow={(row) => editor.current?.scrollToLine(mapScroll(anchors, row, 0))}
      />
      <div className="flex min-h-0 flex-1 flex-col border-t border-border">
        <div className="shrink-0 border-b border-border px-2 py-1 text-xs font-medium text-muted-foreground">
          Result
        </div>
        <ResultEditor
          ref={editor}
          result={result}
          language={language}
          onChange={(next) => setResult(next, true)}
          onScrollLine={(line) => panes.current?.scrollToRow(mapScroll(anchors, line, 1))}
        />
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{unresolved ? "Conflicts are unresolved" : "Replace edits?"}</DialogTitle>
            <DialogDescription>
              {unresolved &&
                `Unresolved conflicts: ${left}. The result may still contain conflict markers. `}
              {draft.overwritesEdits && "Saving replaces your own edits to the file on disk."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            {unresolved && (
              <Button variant="secondary" onClick={() => commit(false, true)}>
                Save, keep conflicted
              </Button>
            )}
            <Button variant="destructive" onClick={() => commit(true, true)}>
              {unresolved ? "Mark resolved anyway" : "Replace and resolve"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
