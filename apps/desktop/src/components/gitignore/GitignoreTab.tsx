import { useMemo, useState } from "react";
import { PencilIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@gitbud/ui/dialog";
import { Input } from "@gitbud/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import {
  useGitignoreAnalysis,
  useGitignoreFile,
  useUntrack,
  useWriteGitignore,
} from "@/hooks/queries/useGitignore";
import {
  addRule,
  appendBlock,
  deleteLine,
  moveRule,
  parseGroups,
  toggleRule,
  updateComment,
  updateRule,
} from "@/lib/gitignoreDoc";
import type { GitignoreFile } from "@/lib/types";
import { useGitignoreStore } from "@/store/useGitignoreStore";
import { useRepoStore } from "@/store/useRepoStore";
import { AddRuleForm } from "./AddRuleForm";
import { AddTemplates } from "./AddTemplates";
import { PathTester } from "./PathTester";
import { RawEditor } from "./RawEditor";
import { RuleRow } from "./RuleRow";

function CommentLine({
  text,
  busy,
  onSave,
}: {
  text: string;
  busy: boolean;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    return (
      <Input
        autoFocus
        aria-label="Comment"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSave(draft);
          if (e.key === "Enter" || e.key === "Escape") setDraft(null);
        }}
        onBlur={() => setDraft(null)}
      />
    );
  }
  return (
    <div className="group flex items-center gap-1 text-xs font-medium text-muted-foreground">
      <span className="min-w-0 truncate">{text}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="iconSm"
            variant="ghost"
            aria-label="Edit comment"
            disabled={busy}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => setDraft(text)}
          >
            <PencilIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Edit comment</TooltipContent>
      </Tooltip>
    </div>
  );
}

function Rules({ repoPath, file }: { repoPath: string; file: GitignoreFile }) {
  const write = useWriteGitignore(repoPath);
  const untrack = useUntrack(repoPath);
  const { data: analysis, error, isPlaceholderData } = useGitignoreAnalysis(repoPath, file.text);
  const [untracking, setUntracking] = useState<string[] | null>(null);
  const groups = useMemo(() => parseGroups(file.text), [file.text]);
  // Results for the previous text are keyed by line numbers that may have moved since.
  const matches = useMemo(
    () => new Map(isPlaceholderData ? [] : analysis?.rules.map((rule) => [rule.line, rule])),
    [analysis, isPlaceholderData],
  );
  const ruleLines = groups.flatMap((g) => g.rules.map((r) => r.line));
  const busy = write.isPending;
  const change = (text: string) => write.mutate({ file, text });

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <AddRuleForm
          busy={busy}
          onAdd={(pattern) => change(addRule(file.text, { pattern, negated: false }))}
        />
        <AddTemplates busy={busy} onAdd={(block) => change(appendBlock(file.text, block))} />
        <PathTester repoPath={repoPath} />
      </div>
      {!file.exists && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          No .gitignore yet. It is created when you add the first rule.
        </p>
      )}
      {file.exists && groups.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">.gitignore has no rules.</p>
      )}
      {error && <p className="p-3 text-xs text-destructive">{String(error)}</p>}
      {analysis?.truncated && (
        <p className="p-3 text-xs text-caution">
          This working tree is very large, so match counts may be incomplete.
        </p>
      )}
      <div className="flex flex-col gap-3 p-3">
        {groups.map((group) => (
          <section key={group.comments[0]?.line ?? group.rules[0]?.line}>
            {group.comments.map((comment) => (
              <CommentLine
                key={comment.line}
                text={comment.text}
                busy={busy}
                onSave={(text) => change(updateComment(file.text, comment.line, text))}
              />
            ))}
            {group.rules.length > 0 && (
              <ul className="rounded-lg border border-border bg-card shadow-card">
                {group.rules.map((rule) => (
                  <RuleRow
                    // The pattern too, so a row's edit state does not move to another rule.
                    key={`${rule.line}:${rule.pattern}`}
                    rule={rule}
                    matches={matches.get(rule.line)}
                    first={rule.line === ruleLines[0]}
                    last={rule.line === ruleLines.at(-1)}
                    busy={busy}
                    onToggle={() => change(toggleRule(file.text, rule.line))}
                    onUpdate={(input) => change(updateRule(file.text, rule.line, input))}
                    onDelete={() => change(deleteLine(file.text, rule.line))}
                    onMove={(direction) => change(moveRule(file.text, rule.line, direction))}
                    onUntrack={setUntracking}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
      <Dialog open={untracking !== null} onOpenChange={(open) => !open && setUntracking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Stop tracking {untracking?.length} {untracking?.length === 1 ? "file" : "files"}?
            </DialogTitle>
            <DialogDescription>
              This runs git rm --cached. The files stay on your disk, but the next commit removes
              them from the repository, and others lose them when they pull it.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 overflow-auto font-mono text-xs">
            {untracking?.slice(0, 100).map((path) => (
              <li key={path} className="truncate">
                {path}
              </li>
            ))}
          </ul>
          {(untracking?.length ?? 0) > 100 && (
            <p className="text-xs text-muted-foreground">
              and {(untracking?.length ?? 0) - 100} more
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setUntracking(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (untracking) untrack.mutate(untracking);
                setUntracking(null);
              }}
            >
              Stop tracking
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function GitignoreTab() {
  const repoPath = useRepoStore((s) => s.selectedRepo);
  if (!repoPath) return null;
  // Keyed, so nothing typed for one repository is applied to another.
  return <GitignoreView key={repoPath} repoPath={repoPath} />;
}

function GitignoreView({ repoPath }: { repoPath: string }) {
  const { data: file, error } = useGitignoreFile(repoPath);
  const raw = useGitignoreStore((s) => s.raw);
  const setRaw = useGitignoreStore((s) => s.setRaw);
  const unsaved = useGitignoreStore((s) => s.drafts[repoPath] !== undefined);

  if (!file) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-sm text-muted-foreground">
        {error ? String(error) : "Loading…"}
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <div className="flex rounded-md border border-input p-0.5 text-xs">
          {[
            { label: "Rules", value: false },
            { label: "Raw text", value: true },
          ].map((mode) => (
            <button
              key={mode.label}
              aria-pressed={raw === mode.value}
              className={cn("focus-ring rounded-sm px-2 py-0.5", raw === mode.value && "bg-accent")}
              onClick={() => setRaw(mode.value)}
            >
              {mode.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">.gitignore in the repository root</span>
        {unsaved && <span className="text-xs text-caution">Unsaved raw edits</span>}
      </div>
      {raw ? (
        <RawEditor repoPath={repoPath} file={file} />
      ) : (
        <Rules repoPath={repoPath} file={file} />
      )}
    </div>
  );
}
