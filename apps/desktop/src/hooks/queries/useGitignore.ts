import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import type { GitignoreFile } from "@/lib/types";

export function useGitignoreFile(repoPath: string) {
  return useQuery({
    queryKey: queryKeys.gitignore(repoPath),
    queryFn: () => api.readGitignore(repoPath),
  });
}

export function useGitignoreAnalysis(repoPath: string, content: string) {
  return useQuery({
    queryKey: queryKeys.gitignoreAnalysis(repoPath, content),
    queryFn: () => api.analyzeGitignore(repoPath, content),
    // Old match counts beat a flicker while the new ones are computed.
    placeholderData: keepPreviousData,
    gcTime: 0,
  });
}

/** Writes the file, refusing if it no longer reads as the version the change was made from. */
export function useWriteGitignore(repoPath: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, text }: { file: GitignoreFile; text: string }) =>
      api.writeGitignore(repoPath, text, file.encoding, file.exists ? file.text : null),
    onError: (error) => toast.error(String(error)),
    // Also after a failure, which usually means the file changed underneath.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) }),
  });
}

export function useUntrack(repoPath: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paths: string[]) => api.untrackFiles(repoPath, paths),
    onSuccess: (_, paths) => toast.success(`Stopped tracking ${paths.length} files`),
    onError: (error) => toast.error(String(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) }),
  });
}
