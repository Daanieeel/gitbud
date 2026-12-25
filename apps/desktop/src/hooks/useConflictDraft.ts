import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { initialResult, type MergeResult } from "@/lib/merge3";
import { draftKey, useConflictStore } from "@/store/useConflictStore";
import type { ConflictSideChoice } from "@/lib/types";

/** One conflicted file: what git has, the resolution in progress and the ways to finish it. */
export function useConflictDraft(repoPath: string, path: string) {
  const queryClient = useQueryClient();
  const key = draftKey(repoPath, path);
  const stored = useConflictStore((s) => s.drafts[key]);
  const setDraft = useConflictStore((s) => s.setDraft);
  const clearDraft = useConflictStore((s) => s.clearDraft);
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.conflict(repoPath, path),
    queryFn: () => api.getConflictDocument(repoPath, path),
    staleTime: 0,
  });
  const document = query.data ?? null;

  const source = document ? `${document.base}\0${document.ours}\0${document.theirs}` : "";
  // A draft built from other stages (a new merge of the same path) is not this conflict's.
  const current = stored && stored.source === source ? stored : null;
  // `source` covers everything of `document` the result is built from.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => (document ? initialResult(document) : null), [source]);
  const result = current?.result ?? fresh;

  const setResult = useCallback(
    (next: MergeResult) => {
      if (!fresh) return;
      setDraft(key, {
        source,
        initialText: current?.initialText ?? fresh.text,
        result: next,
      });
    },
    [key, source, current?.initialText, fresh, setDraft],
  );

  const finish = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) });
    } finally {
      setBusy(false);
    }
  };

  /** `stage` marks the file resolved. `overwrite` ignores edits made on disk meanwhile. */
  const save = (stage: boolean, overwrite = false) =>
    finish(async () => {
      if (!document || !result) return;
      await api.saveConflictResolution(
        repoPath,
        path,
        result.text,
        document.encoding,
        overwrite ? null : document.working_hash,
        stage,
      );
      // Saved but still conflicted: the draft stays, now as the unchanged state.
      if (stage) clearDraft(key);
      else setDraft(key, { source, initialText: result.text, result });
    });

  const chooseSide = (side: ConflictSideChoice) =>
    finish(async () => {
      await api.resolveConflictSide(repoPath, path, side);
      clearDraft(key);
    });

  return {
    document,
    result,
    setResult,
    dirty: current != null && current.result.text !== current.initialText,
    error: query.error ? String(query.error) : null,
    busy,
    save,
    chooseSide,
    discard: () => clearDraft(key),
  };
}

export type ConflictDraftState = ReturnType<typeof useConflictDraft>;
