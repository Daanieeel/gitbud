import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  CheckIcon,
  CodeIcon,
  CopyIcon,
  EyeOffIcon,
  ExternalLinkIcon,
  FileXIcon,
  FolderOpenIcon,
  FolderXIcon,
  GitMergeIcon,
  TerminalIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import type { FileEntry } from "@/lib/types";
import { Button } from "@gitbud/ui/button";
import { Checkbox } from "@gitbud/ui/checkbox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@gitbud/ui/context-menu";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@gitbud/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { copyToClipboard } from "@/lib/clipboard";
import { detectRemoteProvider, remoteFileUrl, type RemoteProvider } from "@/lib/remote-provider";
import { FileTypeIcon } from "@/lib/file-icons";
import { FileStatusIcon, fileStatusKind } from "@/lib/file-status";
import { api } from "@/lib/tauri";
import { useRepoStore } from "@/store/useRepoStore";
import { useConflictStore } from "@/store/useConflictStore";
import { useBlameStore } from "@/store/useBlameStore";
import { useBranches } from "@/hooks/queries/useBranches";
import {
  useAddToGitignore,
  useDiscardFile,
  useIgnoreExtension,
  useIgnoreFolder,
} from "@/hooks/queries/useRepoStatus";
import { useSettingsStore } from "@/store/useSettingsStore";
import { CUSTOM_EDITOR_ID, customEditorName, findEditor } from "@/lib/editors";
import { useCustomEditorIcon } from "@/hooks/queries/useCustomEditorIcon";
import { GitHubMark, GitLabMark, BitbucketMark } from "@gitbud/ui/brand-logo";
import { DiscardDialogTitle } from "./DiscardDialogTitle";
import { FilePathLabel } from "./FilePathLabel";
import type { LfsFileInfo } from "@/lib/types";

const REMOTE_PROVIDER_NAME = {
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  unknown: "Remote",
} satisfies Record<RemoteProvider, string>;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** Every ancestor folder of a repo-relative file path, shallowest first, e.g.
 * "src/components/changes/FileList.tsx" -> ["src", "src/components", "src/components/changes"].
 * Empty for a root-level file, which has no folder to ignore. */
function ancestorFolders(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** A file's extension for a "*.ext" gitignore pattern, or `null` for a file with none (or a
 * dotfile like ".gitignore", where treating the whole name as an "extension" isn't useful). */
function fileExtension(path: string): string | null {
  const basename = path.split("/").pop() ?? "";
  const dotIndex = basename.lastIndexOf(".");
  return dotIndex > 0 ? basename.slice(dotIndex + 1) : null;
}

interface FileListProps {
  files: FileEntry[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onToggle: (path: string, staged: boolean) => void;
  onToggleMany: (paths: string[], staged: boolean) => void;
  onDiscardMany: (paths: string[]) => void;
  /** Whether the focusable list container (or something inside it) currently holds keyboard
   * focus — distinguishes "this file is selected" (blue) from "this file is open in the diff
   * viewer, but the user's focus has moved elsewhere in the app" (grey). */
  hasFocus: boolean;
}

export interface FileListHandle {
  /** Select every file for batch actions (stage/unstage/discard), without touching which
   * file is open in the diff viewer. Used to wire up Cmd/Ctrl+A from the focusable wrapper
   * that actually holds keyboard focus around this list. */
  selectAll: () => void;
}

export const FileList = forwardRef<FileListHandle, FileListProps>(function FileList(
  { files, selectedPath, onSelect, onToggle, onToggleMany, onDiscardMany, hasFocus },
  ref,
) {
  const parentRef = useRef<HTMLDivElement>(null);
  const repoPath = useRepoStore((s) => s.selectedRepo);
  const { data: branchData } = useBranches(repoPath);
  const branch = branchData?.branch ?? null;
  const discardFileMutation = useDiscardFile(repoPath);
  const addToGitignoreMutation = useAddToGitignore(repoPath);
  const ignoreFolderMutation = useIgnoreFolder(repoPath);
  const ignoreExtensionMutation = useIgnoreExtension(repoPath);
  const favoriteEditorId = useSettingsStore((s) => s.settings.favorite_editor);
  const customEditorCommand = useSettingsStore((s) => s.settings.custom_editor_command);
  const favoriteEditorOption = findEditor(favoriteEditorId);
  const isCustomEditor = favoriteEditorId === CUSTOM_EDITOR_ID && !!customEditorCommand;
  const customIcon = useCustomEditorIcon(isCustomEditor ? customEditorCommand : null);
  const editorName =
    favoriteEditorOption?.name ??
    (isCustomEditor && customEditorCommand ? customEditorName(customEditorCommand) : "Editor");
  const openMergeEditor = useConflictStore((s) => s.openEditor);
  const openBlame = useBlameStore((s) => s.open);
  const [confirmDiscardPath, setConfirmDiscardPath] = useState<string | null>(null);
  const [confirmDiscardBatch, setConfirmDiscardBatch] = useState(false);
  const [lfsInfo, setLfsInfo] = useState<Record<string, LfsFileInfo>>({});
  const [remoteInfo, setRemoteInfo] = useState<{ url: string; provider: RemoteProvider } | null>(
    null,
  );

  useEffect(() => {
    setRemoteInfo(null);
    if (!repoPath) return;
    let cancelled = false;
    void api.remoteWebInfo(repoPath).then((info) => {
      if (cancelled || !info) return;
      const [host, url] = info;
      setRemoteInfo({ url, provider: detectRemoteProvider(host) });
    });
    return () => {
      cancelled = true;
    };
  }, [repoPath]);

  // Multi-select: shift-click extends a range from `anchorIndex`, cmd/ctrl-click toggles one
  // file in/out. A plain click always collapses back to a single selection, matching standard
  // file-explorer behavior.
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null);
  // Which row's context menu is currently open, if any — that row stays "focused" (blue) for
  // as long as its menu is open even though opening the menu can itself steal DOM focus away
  // from the list (into the menu's portal), which would otherwise read as `!hasFocus`.
  const [contextMenuPath, setContextMenuPath] = useState<string | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      selectAll: () => {
        setSelectedPaths(new Set(files.map((f) => f.path)));
        setAnchorIndex(files.length - 1);
      },
    }),
    [files],
  );

  // Drop any selected paths that no longer exist (staged/discarded out from under the list)
  // rather than silently batch-acting on stale entries next time.
  useEffect(() => {
    const paths = new Set(files.map((f) => f.path));
    setSelectedPaths((prev) => {
      const next = new Set([...prev].filter((p) => paths.has(p)));
      return next.size === prev.size ? prev : next;
    });
  }, [files]);

  useEffect(() => {
    if (!repoPath || files.length === 0) {
      setLfsInfo({});
      return;
    }
    let cancelled = false;
    void api
      .checkLfsFiles(
        repoPath,
        files.map((f) => f.path),
      )
      .then((infos) => {
        if (cancelled) return;
        setLfsInfo(Object.fromEntries(infos.filter((i) => i.is_lfs).map((i) => [i.path, i])));
      });
    return () => {
      cancelled = true;
    };
  }, [repoPath, files]);

  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 12,
  });

  useEffect(() => {
    if (!selectedPath) return;
    const index = files.findIndex((f) => f.path === selectedPath);
    if (index === -1) return;
    virtualizer.scrollToIndex(index, { align: "auto" });
  }, [selectedPath, files, virtualizer]);

  const handleRowClick = (e: React.MouseEvent, path: string, index: number) => {
    if (e.shiftKey && anchorIndex != null) {
      const [start, end] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
      setSelectedPaths(new Set(files.slice(start, end + 1).map((f) => f.path)));
    } else if (e.metaKey || e.ctrlKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      setAnchorIndex(index);
    } else {
      setSelectedPaths(new Set([path]));
      setAnchorIndex(index);
    }
    onSelect(path);
  };

  // Right-clicking a file outside the current selection collapses the selection to just that
  // file first, mirroring Finder/Explorer — otherwise the batch menu would apply to files the
  // user never meant to include.
  const handleContextMenu = (path: string, index: number) => {
    if (!selectedPaths.has(path)) {
      setSelectedPaths(new Set([path]));
      setAnchorIndex(index);
    }
  };

  const isBatch = selectedPaths.size > 1;
  const selectedList = [...selectedPaths];

  return (
    <div ref={parentRef} className="h-full overflow-auto">
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((row) => {
          const file = files[row.index];
          const rowSelected = selectedPaths.has(file.path);
          const showBatchMenu = isBatch && rowSelected;
          const isDiffOpen = selectedPath === file.path;
          // Blue: this row is selected (or is the diff-open file) while the list has focus, or
          // its own context menu is open. Grey: reserved for the one file open in the diff
          // viewer once focus has moved elsewhere in the app — never for a merely-selected file.
          const isFocused = contextMenuPath
            ? contextMenuPath === file.path
            : hasFocus && (rowSelected || isDiffOpen);
          return (
            <ContextMenu
              key={file.path}
              onOpenChange={(open) => {
                if (open) {
                  handleContextMenu(file.path, row.index);
                  setContextMenuPath(file.path);
                } else if (contextMenuPath === file.path) {
                  setContextMenuPath(null);
                }
              }}
            >
              <ContextMenuTrigger asChild>
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: row.size,
                    transform: `translateY(${row.start}px)`,
                  }}
                  className={cn(
                    "flex items-center gap-2 px-2 text-sm cursor-pointer select-none hover:bg-accent",
                    isDiffOpen && !isFocused && "bg-accent",
                    isFocused && "bg-primary/15",
                    file.status === "conflicted" && "text-destructive",
                  )}
                  onClick={(e) => handleRowClick(e, file.path, row.index)}
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Checkbox
                        checked={file.partially_staged ? "indeterminate" : file.staged}
                        onClick={(e) => e.stopPropagation()}
                        onCheckedChange={(checked) => onToggle(file.path, checked === true)}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      {file.partially_staged
                        ? "Partially staged, click to finish staging the rest"
                        : file.staged
                          ? "Unstage"
                          : "Stage"}
                    </TooltipContent>
                  </Tooltip>
                  {file.status === "conflicted" ? (
                    <TriangleAlertIcon className="size-3.5 shrink-0 text-destructive" />
                  ) : (
                    <FileTypeIcon path={file.path} className="size-3.5 shrink-0" />
                  )}
                  <FilePathLabel path={file.path} />
                  {lfsInfo[file.path] && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="shrink-0 rounded-sm bg-muted px-1 text-[10px] font-medium text-muted-foreground">
                          LFS
                          {lfsInfo[file.path].size != null &&
                            ` · ${formatBytes(lfsInfo[file.path].size!)}`}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Tracked by Git LFS</TooltipContent>
                    </Tooltip>
                  )}
                  {file.status !== "conflicted" && (
                    <FileStatusIcon status={file.status} className="size-3.5" />
                  )}
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                {showBatchMenu ? (
                  <>
                    <ContextMenuItem onSelect={() => onToggleMany(selectedList, true)}>
                      <CheckIcon className="size-3.5" />
                      Stage {selectedList.length} Files
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => onToggleMany(selectedList, false)}>
                      <XIcon className="size-3.5" />
                      Unstage {selectedList.length} Files
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() =>
                        void copyToClipboard(
                          selectedList.map((p) => p.split("/").pop() ?? p).join("\n"),
                        )
                      }
                    >
                      <CopyIcon className="size-3.5" />
                      Copy Names
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyToClipboard(selectedList.join("\n"))}>
                      <CopyIcon className="size-3.5" />
                      Copy Paths
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => addToGitignoreMutation.mutate(selectedList)}>
                      <EyeOffIcon className="size-3.5" />
                      Add {selectedList.length} Files to .gitignore
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onSelect={() => setConfirmDiscardBatch(true)}
                    >
                      <Trash2Icon className="size-3.5" />
                      Discard {selectedList.length} Files
                    </ContextMenuItem>
                  </>
                ) : (
                  <>
                    <ContextMenuItem
                      onSelect={() => {
                        if (!repoPath) return;
                        void revealItemInDir(`${repoPath}/${file.path}`).catch(() =>
                          toast.error(
                            "Couldn't find that file — it may not exist at this path anymore",
                          ),
                        );
                      }}
                    >
                      <FolderOpenIcon className="size-3.5" />
                      Reveal in Finder
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        if (!repoPath) return;
                        void api.openInTerminal(repoPath);
                      }}
                    >
                      <TerminalIcon className="size-3.5" />
                      Open in Terminal
                    </ContextMenuItem>
                    {(favoriteEditorOption || isCustomEditor) && (
                      <ContextMenuItem
                        onSelect={() => {
                          if (!repoPath || !favoriteEditorId) return;
                          void api
                            .openInEditor(
                              `${repoPath}/${file.path}`,
                              favoriteEditorId,
                              customEditorCommand,
                            )
                            .catch((err) => toast.error(String(err)));
                        }}
                      >
                        {favoriteEditorOption ? (
                          <img
                            src={favoriteEditorOption.icon}
                            alt=""
                            className={favoriteEditorOption.id === "zed" ? "size-4" : "size-3.5"}
                          />
                        ) : customIcon ? (
                          <img src={customIcon} alt="" className="size-3.5" />
                        ) : (
                          <CodeIcon className="size-3.5" />
                        )}
                        Open in {editorName}
                      </ContextMenuItem>
                    )}
                    {branch && remoteInfo && (
                      <ContextMenuItem
                        onSelect={() => {
                          void openUrl(
                            remoteFileUrl(remoteInfo.url, remoteInfo.provider, branch, file.path),
                          );
                        }}
                      >
                        {remoteInfo.provider === "github" && <GitHubMark className="size-3.5" />}
                        {remoteInfo.provider === "gitlab" && <GitLabMark className="size-3.5" />}
                        {remoteInfo.provider === "bitbucket" && (
                          <BitbucketMark className="size-3.5" />
                        )}
                        {remoteInfo.provider === "unknown" && (
                          <ExternalLinkIcon className="size-3.5" />
                        )}
                        View File on {REMOTE_PROVIDER_NAME[remoteInfo.provider]}
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onSelect={() => void copyToClipboard(file.path.split("/").pop() ?? file.path)}
                    >
                      <CopyIcon className="size-3.5" />
                      Copy Name
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void copyToClipboard(file.path)}>
                      <CopyIcon className="size-3.5" />
                      Copy Path
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    {file.status === "conflicted" && repoPath && (
                      <ContextMenuItem onSelect={() => openMergeEditor(repoPath, file.path)}>
                        <GitMergeIcon className="size-3.5" />
                        Open in Merge Editor
                      </ContextMenuItem>
                    )}
                    <ContextMenuItem
                      onSelect={() => {
                        // A deleted file only has the version in the last commit to blame.
                        const rev = fileStatusKind(file.status) === "deleted" ? "HEAD" : null;
                        if (repoPath) openBlame(repoPath, file.path, rev);
                      }}
                    >
                      <UserIcon className="size-3.5" />
                      Blame File
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => addToGitignoreMutation.mutate([file.path])}>
                      <EyeOffIcon className="size-3.5" />
                      Ignore This File
                    </ContextMenuItem>
                    {ancestorFolders(file.path).length > 0 && (
                      <ContextMenuSub>
                        <ContextMenuSubTrigger>
                          <FolderXIcon className="size-3.5" />
                          Ignore Folder
                        </ContextMenuSubTrigger>
                        <ContextMenuSubContent>
                          {ancestorFolders(file.path).map((folder, depth) => {
                            const name = folder.slice(folder.lastIndexOf("/") + 1);
                            return (
                              <ContextMenuItem
                                key={folder}
                                onSelect={() => ignoreFolderMutation.mutate(folder)}
                              >
                                <span
                                  className="truncate font-mono text-xs"
                                  style={{ paddingLeft: depth * 6 }}
                                >
                                  {depth > 0 && (
                                    <span className="text-muted-foreground/60">└ </span>
                                  )}
                                  {name}/
                                </span>
                              </ContextMenuItem>
                            );
                          })}
                        </ContextMenuSubContent>
                      </ContextMenuSub>
                    )}
                    {fileExtension(file.path) && (
                      <ContextMenuItem
                        onSelect={() => {
                          const ext = fileExtension(file.path);
                          if (ext) ignoreExtensionMutation.mutate(ext);
                        }}
                      >
                        <FileXIcon className="size-3.5" />
                        Ignore All .{fileExtension(file.path)} Files
                      </ContextMenuItem>
                    )}
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onSelect={() => setConfirmDiscardPath(file.path)}
                    >
                      <Trash2Icon className="size-3.5" />
                      Discard Changes
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>
      <Dialog
        open={confirmDiscardPath !== null}
        onOpenChange={(o) => !o && setConfirmDiscardPath(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="truncate">
              <DiscardDialogTitle path={confirmDiscardPath ?? ""} />
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This permanently discards changes to this file. This can't be undone.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDiscardPath(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!confirmDiscardPath) return;
                discardFileMutation.mutate(confirmDiscardPath);
                setConfirmDiscardPath(null);
              }}
            >
              Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmDiscardBatch} onOpenChange={setConfirmDiscardBatch}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard {selectedList.length} files?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This permanently discards changes to the selected files. This can't be undone.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDiscardBatch(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmDiscardBatch(false);
                onDiscardMany(selectedList);
              }}
            >
              Discard
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
});
