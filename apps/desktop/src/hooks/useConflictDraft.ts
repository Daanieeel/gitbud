import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { initialResult, type MergeResult } from "@/lib/merge3";
import { draftKey, useConflictStore } from "@/store/useConflictStore";
import type { ConflictSideChoice } from "@/lib/types";

const TYPING_PAUSE_MS = 600;
const UNDO_LIMIT = 200;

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
    gcTime: 0,
    // It fails for a file that is no longer conflicted, which retrying does not change.
    retry: false,
  });
  const document = query.data ?? null;

  const source = document ? `${document.base}\0${document.ours}\0${document.theirs}` : "";
  // A draft built from other stages (a new merge of the same path) is not this conflict's.
  const current = stored && stored.source === source ? stored : null;
  // `source` covers everything of `document` the result is built from.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fresh = useMemo(() => (document ? initialResult(document) : null), [source]);
  const result = current?.result ?? fresh;

  /** `typing` merges changes made in quick succession into one undo step. */
  const setResult = useCallback(
    (next: MergeResult, typing = false) => {
      if (!fresh) return;
      const draft = useConflictStore.getState().drafts[key];
      const previous = draft && draft.source === source ? draft : null;
      const now = Date.now();
      const sameStep = typing && previous != null && now - previous.changedAt < TYPING_PAUSE_MS;
      setDraft(key, {
        source,
        initialText: previous?.initialText ?? fresh.text,
        result: next,
        past: sameStep
          ? previous.past
          : [...(previous?.past ?? []), previous?.result ?? fresh].slice(-UNDO_LIMIT),
        future: [],
        changedAt: typing ? now : 0,
      });
    },
    [key, source, fresh, setDraft],
  );

  const undo = () => {
    const before = current?.past.at(-1);
    if (!current || !before) return;
    setDraft(key, {
      ...current,
      result: before,
      past: current.past.slice(0, -1),
      future: [current.result, ...current.future],
      changedAt: 0,
    });
  };

  const redo = () => {
    const [after, ...rest] = current?.future ?? [];
    if (!current || !after) return;
    setDraft(key, {
      ...current,
      result: after,
      past: [...current.past, current.result],
      future: rest,
      changedAt: 0,
    });
  };

  const finish = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      await queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) });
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
      else
        setDraft(key, {
          source,
          initialText: result.text,
          result,
          past: [],
          future: [],
          changedAt: 0,
        });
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
    undo,
    redo,
    canUndo: (current?.past.length ?? 0) > 0,
    canRedo: (current?.future.length ?? 0) > 0,
    /** Saving would replace text on disk that neither git nor this draft wrote. */
    overwritesEdits: !!document?.working_modified && document.working !== result?.text,
    dirty: current != null && current.result.text !== current.initialText,
    error: query.error ? String(query.error) : null,
    busy,
    save,
    chooseSide,
    discard: () => clearDraft(key),
  };
}

export type ConflictDraftState = ReturnType<typeof useConflictDraft>;
