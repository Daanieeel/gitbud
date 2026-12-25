import { Button } from "@gitbud/ui/button";
import { Textarea } from "@gitbud/ui/textarea";
import { useWriteGitignore } from "@/hooks/queries/useGitignore";
import { detectEol, editFromDisplay, toDisplayText } from "@/lib/merge3";
import type { GitignoreFile } from "@/lib/types";
import { useGitignoreStore } from "@/store/useGitignoreStore";

export function RawEditor({ repoPath, file }: { repoPath: string; file: GitignoreFile }) {
  const draft = useGitignoreStore((s) => s.drafts[repoPath]);
  const setDraft = useGitignoreStore((s) => s.setDraft);
  const write = useWriteGitignore(repoPath);
  const text = draft?.text ?? file.text;
  const changedElsewhere = draft !== undefined && draft.base !== file.text;

  const change = (value: string) => {
    const edit = editFromDisplay(text, value, detectEol(file.text));
    if (!edit) return;
    const next = text.slice(0, edit.start) + edit.insert + text.slice(edit.end);
    const base = draft?.base ?? file.text;
    setDraft(repoPath, next === base ? null : { base, text: next });
  };

  const save = () => {
    if (!draft || write.isPending) return;
    write.mutate({ file, text: draft.text }, { onSuccess: () => setDraft(repoPath, null) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
      {changedElsewhere && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-caution">
          .gitignore changed on disk while you were editing.
          <Button size="sm" variant="secondary" onClick={() => setDraft(repoPath, null)}>
            Load the new version
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDraft(repoPath, { base: file.text, text })}
          >
            Keep my text
          </Button>
        </div>
      )}
      <Textarea
        aria-label=".gitignore"
        spellCheck={false}
        value={toDisplayText(text)}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return;
          e.preventDefault();
          if (!changedElsewhere) save();
        }}
        className="min-h-0 flex-1 font-mono text-xs"
      />
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={!draft}
          onClick={() => setDraft(repoPath, null)}
        >
          Discard edits
        </Button>
        <Button size="sm" disabled={!draft || changedElsewhere || write.isPending} onClick={save}>
          Save
        </Button>
      </div>
    </div>
  );
}
