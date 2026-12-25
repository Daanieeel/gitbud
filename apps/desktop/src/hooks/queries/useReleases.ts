import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";
import { useNetworkStore } from "@/store/useNetworkStore";
import { useGitHubStore } from "@/store/useGitHubStore";
import { brokenReasonOf, isBrokenTokenError } from "@/lib/githubAuth";
import { retryUnlessRateLimited } from "@/lib/rateLimit";
import type { ReleaseAsset, ReleasePage } from "@/lib/types";

/** Paginated releases, seeding the first page from the local mirror so it shows at once and
 * while offline. */
export function useReleaseList(repoPath: string | null, login: string | null) {
  const queryClient = useQueryClient();
  const signedOut = useGitHubStore((s) => s.brokenLogin !== null && s.brokenLogin === login);
  const query = useInfiniteQuery({
    queryKey: queryKeys.releaseList(repoPath ?? "", login ?? ""),
    queryFn: async ({ pageParam }) => {
      if (!repoPath || !login) throw new Error("useReleaseList: query ran while disabled");
      if (pageParam === 1) {
        try {
          const cached = await api.getCachedReleases(repoPath);
          if (cached.length > 0) {
            queryClient.setQueryData(
              queryKeys.releaseList(repoPath, login),
              (old: InfiniteData<ReleasePage, number> | undefined) =>
                old ?? { pages: [{ releases: cached, has_more: false }], pageParams: [1] },
            );
          }
        } catch {
          // Local mirror unavailable, fall through to the live fetch below.
        }
      }
      if (useNetworkStore.getState().shouldSkip()) {
        throw new Error("Skipping GitHub request: already offline.");
      }
      try {
        const page = await api.githubListReleases(repoPath, login, pageParam);
        useNetworkStore.getState().noteSuccess();
        return page;
      } catch (err) {
        const message = String(err);
        useNetworkStore.getState().noteError(message);
        if (isBrokenTokenError(message)) {
          useGitHubStore.getState().markBroken(login, brokenReasonOf(message));
        }
        throw err;
      }
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => (lastPage.has_more ? allPages.length + 1 : undefined),
    enabled: !!repoPath && !!login && !signedOut,
    retry: retryUnlessRateLimited,
  });
  return { ...query, releases: query.data?.pages.flatMap((p) => p.releases) ?? [] };
}

export function useReleaseCommit(repoPath: string, login: string, reference: string) {
  return useQuery({
    queryKey: queryKeys.releaseCommit(repoPath, login, reference),
    queryFn: () => api.githubGetReleaseCommit(repoPath, login, reference),
    retry: 1,
  });
}

/** Asks where to save an asset, then downloads it there. */
export function useSaveAsset(repoPath: string, login: string) {
  return useMutation({
    mutationFn: async (asset: ReleaseAsset) => {
      const dest = await save({ defaultPath: asset.name });
      if (!dest) return false;
      await api.githubDownloadReleaseAsset(repoPath, login, asset.id, dest);
      return true;
    },
    onSuccess: (saved, asset) => {
      if (saved) toast.success(`Saved ${asset.name}`);
    },
    onError: (err, asset) =>
      toast.error(`Could not save ${asset.name}`, { description: String(err) }),
  });
}

export function useCheckoutTag(repoPath: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tag: string) => api.checkoutTag(repoPath, tag),
    onSuccess: (_, tag) => toast.success(`Checked out ${tag}, HEAD is now detached`),
    onError: (err, tag) => toast.error(`Could not check out ${tag}`, { description: String(err) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) }),
  });
}
