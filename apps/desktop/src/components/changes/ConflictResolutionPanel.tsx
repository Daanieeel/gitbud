import { useState } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import { CheckIcon, Maximize2Icon, PencilIcon, UserIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@gitbud/ui/button";
import { cn } from "@gitbud/ui/utils";
import { useToggleStaged } from "@/hooks/queries/useRepoStatus";
import { useConflictDraft } from "@/hooks/useConflictDraft";
import { useConflictStore } from "@/store/useConflictStore";
import { applyPick, hasConflictMarkers, unresolvedCount } from "@/lib/merge3";
import { MergeBlockView } from "./MergeBlockView";
import { ConflictSideChoice, needsSideChoice } from "./ConflictSideChoice";

interface ConflictResolutionPanelProps {
  repoPath: string;
  path: string;
}

export function ConflictResolutionPanel({ repoPath, path }: ConflictResolutionPanelProps) {
  const [view, setView] = useState<"merge" | "raw">("merge");
  const [confirmingOverwrite, setConfirmingOverwrite] = useState(false);
  const toggleStagedMutation = useToggleStaged(repoPath);
  const openEditor = useConflictStore((s) => s.openEditor);
  const { document, result, setResult, overwritesEdits, busy, error, save, chooseSide } =
    useConflictDraft(repoPath, path);

  const report = (action: Promise<unknown>) => void action.catch((e) => toast.error(String(e)));

  if (!document || !result) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
        {error ?? "Loading…"}
      </div>
    );
  }

  const wholeFileOnly = needsSideChoice(document);
  const left = unresolvedCount(result);
  const hasMarkers = hasConflictMarkers(document.working ?? "");

  const saveResolution = () => {
    if (overwritesEdits && !confirmingOverwrite) {
      setConfirmingOverwrite(true);
      return;
    }
    setConfirmingOverwrite(false);
    report(save(true));
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
        <span className="mr-2 truncate text-sm font-medium text-destructive">
          {path}, conflicted
        </span>
        {!wholeFileOnly && (
          <>
            <div className="flex rounded-md border border-input p-0.5 text-xs">
              <button
                className={cn("focus-ring rounded-sm px-2 py-0.5", view === "merge" && "bg-accent")}
                onClick={() => setView("merge")}
              >
                3-way merge
              </button>
              <button
                className={cn("focus-ring rounded-sm px-2 py-0.5", view === "raw" && "bg-accent")}
                onClick={() => setView("raw")}
              >
                Raw
              </button>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => report(chooseSide("ours"))}
            >
              <UserIcon className="size-3.5" />
              Use Mine (whole file)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => report(chooseSide("theirs"))}
            >
              <UsersIcon className="size-3.5" />
              Use Theirs (whole file)
            </Button>
          </>
        )}
        <Button size="sm" onClick={() => openEditor(repoPath, path)}>
          <Maximize2Icon className="size-3.5" />
          Open Merge Editor
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void openPath(`${repoPath}/${path}`)}>
          <PencilIcon className="size-3.5" />
          Edit Manually
        </Button>
        {!wholeFileOnly && (
          <Button
            size="sm"
            disabled={busy || hasMarkers}
            onClick={() => toggleStagedMutation.mutate({ paths: [path], staged: true })}
          >
            <CheckIcon className="size-3.5" />
            Mark Resolved
          </Button>
        )}
        {!wholeFileOnly && hasMarkers && (
          <span className="text-xs text-muted-foreground">
            Conflict markers still present. Resolve them before marking as resolved.
          </span>
        )}
      </div>
      {wholeFileOnly ? (
        <ConflictSideChoice
          document={document}
          busy={busy}
          onChoose={(side) => report(chooseSide(side))}
        />
      ) : view === "raw" ? (
        <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap">
          {document.working}
        </pre>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto">
          {result.blocks.length === 0 && (
            <p className="p-4 text-center text-sm text-muted-foreground">
              Every change merges cleanly. Save to resolve the file.
            </p>
          )}
          {result.blocks.map((block, index) => (
            <MergeBlockView
              key={index}
              number={index + 1}
              block={block}
              onPick={(pick) => setResult(applyPick(result, index, pick))}
            />
          ))}
          <div className="flex flex-wrap items-center gap-2 p-2">
            <Button size="sm" disabled={left > 0 || busy} onClick={saveResolution}>
              <CheckIcon className="size-3.5" />
              {confirmingOverwrite ? "Replace my edits on disk" : "Save Resolution"}
            </Button>
            {left > 0 && (
              <span className="text-xs text-muted-foreground">
                Pick a side for every conflict above ({left} left).
              </span>
            )}
            {overwritesEdits && (
              <span className="text-xs text-caution">
                The file on disk holds edits of your own. Saving replaces them.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
