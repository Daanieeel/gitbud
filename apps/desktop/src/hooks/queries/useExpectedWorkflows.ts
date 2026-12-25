import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import type { PullRequest } from "@/lib/types";

/** The workflows that should report checks on `pr` if merged into `baseRef`. Read locally, so it
 * needs no network. `repoPath: null` disables it. */
export function useExpectedWorkflows(repoPath: string | null, pr: PullRequest, baseRef: string) {
  return useQuery({
    queryKey: queryKeys.expectedWorkflows(repoPath ?? "", pr.head_sha, baseRef),
    queryFn: () =>
      api.expectedPrWorkflows(repoPath ?? "", pr.head_sha, pr.base_sha, pr.head_ref, baseRef),
    enabled: !!repoPath,
  });
}
