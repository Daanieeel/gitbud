import {
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GitCommitIcon,
  GitCompareIcon,
  SaveIcon,
  TagIcon,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Avatar } from "@gitbud/ui/avatar";
import { Button } from "@gitbud/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { ExternalMarkdown } from "@/components/ExternalMarkdown";
import { RelativeTime } from "@/components/pr/RelativeTime";
import { useCheckoutTag, useReleaseCommit, useSaveAsset } from "@/hooks/queries/useReleases";
import { copyToClipboard } from "@/lib/clipboard";
import { commitUrl, compareUrl, formatAssetSize } from "@/lib/releases";
import type { Release } from "@/lib/types";
import { ReleaseBadges } from "./ReleaseBadges";

const LINK = "rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-ring";

interface ReleaseDetailProps {
  repoPath: string;
  login: string;
  /** The repository's web URL, null while unknown. */
  repoUrl: string | null;
  release: Release;
  previous: Release | null;
}

export function ReleaseDetail({ repoPath, login, repoUrl, release, previous }: ReleaseDetailProps) {
  // A draft's tag is only created on publish, so its commit comes from the target branch.
  const commit = useReleaseCommit(repoPath, login, release.draft ? release.target : release.tag);
  const saveAsset = useSaveAsset(repoPath, login);
  const checkout = useCheckoutTag(repoPath);
  const tagged = commit.data;

  const copyTag = async () => {
    await copyToClipboard(release.tag);
    toast.success(`Copied ${release.tag}`);
  };

  return (
    <div className="min-w-0 flex-1 overflow-auto">
      <div className="flex flex-col gap-4 p-4">
        <header className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 text-base font-semibold break-words">{release.name}</h2>
            <ReleaseBadges release={release} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {release.author_login && (
              <>
                <Avatar
                  src={release.author_avatar_url ?? undefined}
                  alt={release.author_login}
                  className="size-4"
                />
                <span>{release.author_login}</span>
              </>
            )}
            <span>{release.published_at ? "published" : "created"}</span>
            <RelativeTime iso={release.published_at ?? release.created_at} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="flex items-center gap-1">
              <TagIcon className="size-3.5 text-muted-foreground" />
              <span className="font-mono">{release.tag}</span>
            </span>
            <span className="flex min-w-0 items-center gap-1">
              <GitCommitIcon className="size-3.5 shrink-0 text-muted-foreground" />
              {tagged ? (
                <>
                  <button
                    type="button"
                    className={`${LINK} font-mono`}
                    disabled={!repoUrl}
                    onClick={() => void openUrl(commitUrl(repoUrl!, tagged.sha))}
                  >
                    {tagged.sha.slice(0, 7)}
                  </button>
                  <span className="max-w-80 truncate">{tagged.summary}</span>
                </>
              ) : (
                <span className="text-muted-foreground">
                  {commit.isError ? `Target: ${release.target}` : "Loading commit…"}
                </span>
              )}
            </span>
            {previous && repoUrl && (
              <button
                type="button"
                className={`${LINK} flex items-center gap-1`}
                onClick={() => void openUrl(compareUrl(repoUrl, previous.tag, release.tag))}
              >
                <GitCompareIcon className="size-3.5" />
                Compare with {previous.tag}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void openUrl(release.url)}>
              <ExternalLinkIcon />
              Open on GitHub
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void copyTag()}>
              <CopyIcon />
              Copy tag
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                {/* A disabled button gets no pointer events, the span keeps the tooltip. */}
                <span tabIndex={release.draft ? 0 : -1}>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={release.draft || checkout.isPending}
                    onClick={() => checkout.mutate(release.tag)}
                  >
                    <TagIcon />
                    {checkout.isPending ? "Checking out…" : "Checkout tag"}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {release.draft
                  ? "A draft has no tag until it is published"
                  : "Checks out the tagged commit with a detached HEAD"}
              </TooltipContent>
            </Tooltip>
          </div>
        </header>

        <section className="border-t border-border pt-3">
          {release.body?.trim() ? (
            <ExternalMarkdown content={release.body} />
          ) : (
            <p className="text-sm text-muted-foreground">No release notes</p>
          )}
        </section>

        <section className="flex flex-col gap-1 border-t border-border pt-3">
          <h3 className="text-sm font-medium">Assets ({release.assets.length})</h3>
          {release.assets.length === 0 && (
            <p className="text-sm text-muted-foreground">No files attached to this release</p>
          )}
          {release.assets.map((asset) => {
            const saving = saveAsset.isPending && saveAsset.variables?.id === asset.id;
            return (
              <div key={asset.id} className="flex items-center gap-3 rounded-sm px-1 py-1 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{asset.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatAssetSize(asset.size)}
                </span>
                {asset.download_count !== null && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {asset.download_count} {asset.download_count === 1 ? "download" : "downloads"}
                  </span>
                )}
                {saving && <span className="shrink-0 text-xs text-caution">Saving…</span>}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="iconSm"
                      variant="ghost"
                      aria-label={`Download ${asset.name} in browser`}
                      onClick={() => void openUrl(asset.url)}
                    >
                      <DownloadIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Download in browser</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="iconSm"
                      variant="ghost"
                      aria-label={`Save ${asset.name} as`}
                      disabled={saveAsset.isPending}
                      onClick={() => saveAsset.mutate(asset)}
                    >
                      <SaveIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Save as…</TooltipContent>
                </Tooltip>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
