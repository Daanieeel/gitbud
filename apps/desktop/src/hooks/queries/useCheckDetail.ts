import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { formatApiError } from "@/lib/apiError";
import { useNetworkStore } from "@/store/useNetworkStore";

const RUNNING_JOB_POLL_MS = 5_000;

/** Runs a GitHub call with the app's shared offline bookkeeping. */
async function online<T>(call: () => Promise<T>): Promise<T> {
  if (useNetworkStore.getState().shouldSkip()) {
    throw new Error("You are offline. Reconnect to load this from GitHub.");
  }
  try {
    const result = await call();
    useNetworkStore.getState().noteSuccess();
    return result;
  } catch (err) {
    useNetworkStore.getState().noteError(String(err));
    throw err;
  }
}

/** One check's job steps or report. Polls while the check is still running, since GitHub
 * publishes step status live but no log. */
export function useCheckDetail(repoPath: string, login: string, checkUrl: string) {
  return useQuery({
    queryKey: queryKeys.ciCheck(repoPath, login, checkUrl),
    queryFn: () => online(() => api.githubGetCheckDetail(repoPath, login, checkUrl)),
    refetchInterval: (query) =>
      query.state.data && query.state.data.status !== "completed" ? RUNNING_JOB_POLL_MS : false,
    retry: 1,
  });
}

/** A finished job's log. `jobId` is null while there is none to fetch. */
export function useJobLog(repoPath: string, login: string, jobId: string | null) {
  return useQuery({
    queryKey: queryKeys.ciJobLog(repoPath, login, jobId ?? ""),
    queryFn: () => online(() => api.githubGetJobLog(repoPath, login, jobId!)),
    enabled: jobId !== null,
    // A finished log never changes, and is too large to keep around once closed.
    staleTime: Infinity,
    gcTime: 30_000,
    // The log can lag a few seconds behind the job turning completed.
    retry: 2,
  });
}

export function useRerunFailedJobs(repoPath: string, login: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => online(() => api.githubRerunFailedJobs(repoPath, login, runId)),
    onSuccess: () => {
      toast.success("Re-running failed jobs. The new run shows up in the checks shortly.");
      void queryClient.invalidateQueries({ queryKey: ["check-runs", repoPath] });
      void queryClient.invalidateQueries({ queryKey: ["ci-check", repoPath] });
    },
    onError: (err) => {
      const { title, description } = formatApiError(String(err));
      toast.error(title, { description });
    },
  });
}
