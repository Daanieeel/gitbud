import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "@/lib/tauri";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { runGitSync } from "@/lib/gitSync";
import { clearAutoStagedPaths } from "@/hooks/queries/useRepoStatus";
import type { RepoEntry } from "@/lib/types";

/** Restores the last-open repo across app restarts, so launching GitBud doesn't always land
 * back on whatever repo happens to be first in the sidebar. */
const LAST_REPO_KEY = "last-selected-repo";

export type RepoTab = "changes" | "history" | "pulls" | "issues" | "releases" | "gitignore";

interface RepoState {
  repos: RepoEntry[];
  selectedRepo: string | null;
  /** Paths in `repos` that currently hold no repository. Nothing should query these. */
  missing: string[];
  /** The missing repo being cloned again, if any. */
  recloning: string | null;

  // UI-only selection state. The data these select INTO (status, diffs, commit files, ...) all
  // lives in TanStack Query, keyed off (selectedRepo, ...this selection) — see
  // src/hooks/queries/*. This store only ever holds "what's picked", never fetched data.
  selectedFilePath: string | null;
  selectedCommitOid: string | null;
  selectedCommitFilePath: string | null;

  // Lives here (not as local component state) so it survives switching away from the Changes
  // tab and back — CommitBox unmounts on tab switch, local state wouldn't.
  commitSummary: string;
  commitDescription: string;
  amending: boolean;

  activeTab: RepoTab;

  globalListenersReady: boolean;

  initGlobalListeners: () => Promise<void>;
  loadRepos: () => Promise<void>;
  /** Re-derives one repo's entry (sidebar group) after its remotes may have changed. */
  syncRepo: (path: string) => Promise<void>;
  selectRepo: (path: string) => Promise<void>;
  /** Re-checks which repos are gone or back. */
  refreshMissing: (paths?: string[]) => Promise<void>;
  relocateRepo: (oldPath: string, newPath: string) => Promise<void>;
  recloneRepo: (oldPath: string, url: string, dest: string, sshKeyPath?: string) => Promise<void>;
  setActiveTab: (tab: RepoTab) => void;

  selectFile: (path: string | null) => void;
  setCommitSummary: (value: string) => void;
  setCommitDescription: (value: string) => void;
  setAmending: (value: boolean) => void;

  selectCommit: (oid: string | null) => void;
  selectCommitFile: (path: string | null) => void;

  addExistingRepo: (path: string) => Promise<void>;
  cloneRepo: (url: string, dest: string) => Promise<void>;
  createNewRepo: (
    path: string,
    defaultBranch?: string,
    files?: { name: string; contents: string }[],
  ) => Promise<void>;
  removeRepo: (path: string) => Promise<void>;
}

/** Every query keyed off this repo path — status, branches, log, stashes, tags, worktrees, etc.
 * `invalidateQueries` matches by prefix, so this one call is the fs-watcher's entire refresh
 * list; no hand-maintained "everything that could have changed" chain to keep in sync. */
function invalidateRepo(repoPath: string) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.repo(repoPath) });
}

/** Warms the caches a newly-selected repo's UI reads from immediately, so switching repos
 * doesn't show a blank/loading flash for data that's cheap to have ready up front. */
function prefetchRepo(repoPath: string) {
  return Promise.all([
    queryClient.prefetchQuery({
      queryKey: queryKeys.status(repoPath),
      queryFn: () => api.getStatus(repoPath),
    }),
    queryClient.prefetchQuery({
      queryKey: queryKeys.branches(repoPath),
      queryFn: async () => ({
        branch: await api.getCurrentBranch(repoPath),
        branches: await api.listBranches(repoPath),
      }),
    }),
    queryClient.prefetchQuery({
      queryKey: queryKeys.aheadBehind(repoPath),
      queryFn: () =>
        api
          .getAheadBehind(repoPath)
          .catch(() => ({ ahead: 0, behind: 0, published: true, head_on_remote: true })),
    }),
    queryClient.prefetchQuery({
      queryKey: queryKeys.stashes(repoPath),
      queryFn: () => api.listStashes(repoPath),
    }),
    queryClient.prefetchInfiniteQuery({
      queryKey: queryKeys.log(repoPath),
      queryFn: ({ pageParam }: { pageParam: number }) => api.getLog(repoPath, 100, pageParam),
      initialPageParam: 0,
    }),
  ]);
}

/** The selected repo, unless it is missing: the one anything that reads the repository wants. */
export function selectActiveRepo(state: Pick<RepoState, "selectedRepo" | "missing">) {
  const { selectedRepo, missing } = state;
  return selectedRepo && missing.includes(selectedRepo) ? null : selectedRepo;
}

export const useRepoStore = create<RepoState>((set, get) => ({
  repos: [],
  selectedRepo: null,
  missing: [],
  recloning: null,

  selectedFilePath: null,
  selectedCommitOid: null,
  selectedCommitFilePath: null,

  commitSummary: "",
  commitDescription: "",
  amending: false,

  activeTab: "changes",

  globalListenersReady: false,

  initGlobalListeners: async () => {
    if (get().globalListenersReady) return;
    set({ globalListenersReady: true });
    await listen<string>("repo-changed", (event) => {
      const path = event.payload;
      if (path !== get().selectedRepo) return;
      // Deleting the folder raises events too: check before refetching anything from it.
      void api
        .findMissingRepos([path])
        .catch(() => [])
        .then(async (gone) => {
          if (gone.length > 0 || get().missing.includes(path)) return get().refreshMissing();
          invalidateRepo(path);
          await get().syncRepo(path);
        });
    });
  },

  loadRepos: async () => {
    const repos = await api.loadRepos();
    // Before the list is shown, so no row ever queries a repo that is gone.
    await get().refreshMissing(repos.map((r) => r.path));
    set({ repos });
    if (!get().selectedRepo && repos.length > 0) {
      const lastPath = window.localStorage.getItem(LAST_REPO_KEY);
      const last = lastPath ? repos.find((r) => r.path === lastPath) : undefined;
      await get().selectRepo((last ?? repos[0]).path);
    }
  },

  syncRepo: async (path) => {
    const repos = await api.syncRepo(path).catch(() => null);
    if (repos) set({ repos });
  },

  selectRepo: async (path) => {
    const prev = get().selectedRepo;
    if (prev === path) return;
    if (prev) await api.stopWatch(prev).catch(() => {});
    window.localStorage.setItem(LAST_REPO_KEY, path);
    await get().refreshMissing();

    set({
      selectedRepo: path,
      selectedFilePath: null,
      selectedCommitOid: null,
      selectedCommitFilePath: null,
    });

    if (get().missing.includes(path)) return;
    await api.startWatch(path).catch(() => {});
    // Picks up remote changes made while this repo wasn't being watched.
    void get().syncRepo(path);
    await prefetchRepo(path);
  },

  refreshMissing: async (paths = get().repos.map((r) => r.path)) => {
    const found = await api.findMissingRepos(paths).catch(() => null);
    if (!found) return;
    const before = get().missing;
    // A clone in progress already looks like a repository; it stays missing until it is done.
    const { recloning } = get();
    // `paths` can be a subset, so repos that weren't checked keep what is known about them.
    const missing = before.filter((p) => !paths.includes(p) || p === recloning);
    for (const path of found) {
      if (!missing.includes(path)) missing.push(path);
    }
    const lost = missing.filter((p) => !before.includes(p));
    const back = before.filter((p) => !missing.includes(p) && paths.includes(p));
    if (lost.length === 0 && back.length === 0) return;
    const { selectedRepo } = get();
    if (selectedRepo && lost.includes(selectedRepo)) {
      set({
        missing,
        selectedFilePath: null,
        selectedCommitOid: null,
        selectedCommitFilePath: null,
      });
    } else {
      set({ missing });
    }
    for (const path of lost) {
      void api.stopWatch(path).catch(() => {});
      void queryClient.cancelQueries({ queryKey: queryKeys.repo(path) });
    }
    for (const path of back) {
      invalidateRepo(path);
      if (path !== selectedRepo) continue;
      await api.startWatch(path).catch(() => {});
      void get().syncRepo(path);
      void prefetchRepo(path).catch(() => {});
    }
  },

  relocateRepo: async (oldPath, newPath) => {
    const { repos, path } = await api.relocateRepo(oldPath, newPath);
    const { selectedRepo } = get();
    const wasSelected = selectedRepo === oldPath;
    set({
      repos,
      missing: get().missing.filter((p) => p !== oldPath && p !== path),
      selectedRepo: wasSelected ? null : selectedRepo,
    });
    queryClient.removeQueries({ queryKey: queryKeys.repo(oldPath) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
    clearAutoStagedPaths(oldPath);
    if (wasSelected) await get().selectRepo(path);
  },

  recloneRepo: async (oldPath, url, dest, sshKeyPath) => {
    set({ recloning: oldPath });
    try {
      let cloned = false;
      let failure = "The clone did not finish";
      await runGitSync(
        dest,
        async () => {
          await api.gitClone(url, dest, sshKeyPath);
          cloned = true;
        },
        {
          description: `Cloning ${url}…`,
          doneMessage: `Cloned ${url}`,
          onError: (message) => {
            failure = message;
            return true;
          },
        },
      );
      if (!cloned) throw new Error(failure);
      await get().relocateRepo(oldPath, dest);
    } finally {
      set({ recloning: null });
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),

  selectFile: (path) => set({ selectedFilePath: path }),

  setCommitSummary: (value) => set({ commitSummary: value }),
  setCommitDescription: (value) => set({ commitDescription: value }),
  setAmending: (value) => set({ amending: value }),

  selectCommit: (oid) => set({ selectedCommitOid: oid, selectedCommitFilePath: null }),
  selectCommitFile: (path) => set({ selectedCommitFilePath: path }),

  addExistingRepo: async (path) => {
    const repos = await api.addRepo(path);
    set({ repos });
    await get().selectRepo(path);
  },
  cloneRepo: async (url, dest) => {
    await runGitSync(dest, () => api.gitClone(url, dest), {
      description: `Cloning ${url}…`,
      doneMessage: `Cloned ${url}`,
    });
    const repos = await api.addRepo(dest);
    set({ repos });
    await get().selectRepo(dest);
  },
  createNewRepo: async (path, defaultBranch, files) => {
    await api.initRepo(path, defaultBranch);
    for (const file of files ?? []) {
      await api.writeTextFile(`${path}/${file.name}`, file.contents);
    }
    const repos = await api.addRepo(path);
    set({ repos });
    await get().selectRepo(path);
  },
  removeRepo: async (path) => {
    const repos = await api.removeRepo(path);
    set({ repos, missing: get().missing.filter((p) => p !== path) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
    // Switch away from the removed repo BEFORE evicting its query cache: removeQueries on a
    // still-actively-observed key transiently clears its data out from under whatever's reading
    // it. Reassigning `selectedRepo` first unsubscribes those observers.
    if (get().selectedRepo === path) {
      set({ selectedRepo: null });
      if (repos.length > 0) await get().selectRepo(repos[0].path);
    }
    queryClient.removeQueries({ queryKey: queryKeys.repo(path) });
    clearAutoStagedPaths(path);
  },
}));
