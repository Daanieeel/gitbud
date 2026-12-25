import type { Release } from "./types";

/** The release to compare against: the next older published one, skipping pre-releases when
 * comparing a full release so the range covers everything since the last full one. `releases`
 * is newest first. */
export function previousRelease(releases: Release[], id: string): Release | null {
  const at = releases.findIndex((r) => r.id === id);
  if (at === -1) return null;
  const current = releases[at];
  return (
    releases.slice(at + 1).find((r) => !r.draft && (current.prerelease || !r.prerelease)) ?? null
  );
}

const encodeRef = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");

export function compareUrl(repoUrl: string, from: string, to: string): string {
  return `${repoUrl}/compare/${encodeRef(from)}...${encodeRef(to)}`;
}

export function commitUrl(repoUrl: string, sha: string): string {
  return `${repoUrl}/commit/${sha}`;
}

const UNITS = ["B", "KB", "MB", "GB"];

export function formatAssetSize(bytes: number): string {
  const unit = Math.min(
    UNITS.length - 1,
    Math.max(0, Math.floor(Math.log(bytes || 1) / Math.log(1024))),
  );
  const value = bytes / 1024 ** unit;
  return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit]}`;
}

export function filterReleases(releases: Release[], query: string): Release[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return releases;
  return releases.filter((r) =>
    [r.name, r.tag, r.author_login ?? ""].some((value) => value.toLowerCase().includes(needle)),
  );
}
