import { githubFetch } from "@/lib/github";

const RELEASES_API = "https://api.github.com/repos/Daanieeel/gitbud/releases";

interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface GitHubRelease {
  tag_name: string;
  html_url: string;
  published_at: string | null;
  body: string | null;
  assets: GitHubReleaseAsset[];
}

export interface ReleaseFile {
  href: string;
  /** Rounded megabytes, for display. */
  megabytes: string;
}

export interface ReleaseAssets {
  macArm: ReleaseFile | null;
  macIntel: ReleaseFile | null;
  windowsExe: ReleaseFile | null;
  windowsMsi: ReleaseFile | null;
  linuxAppImage: ReleaseFile | null;
  linuxDeb: ReleaseFile | null;
  linuxRpm: ReleaseFile | null;
}

const PATTERNS = {
  macArm: /_aarch64\.dmg$/i,
  macIntel: /_x(64|86_64)\.dmg$/i,
  windowsExe: /-setup\.exe$/i,
  windowsMsi: /\.msi$/i,
  linuxAppImage: /\.AppImage$/i,
  linuxDeb: /\.deb$/i,
  linuxRpm: /\.rpm$/i,
} satisfies Record<keyof ReleaseAssets, RegExp>;

export async function getReleases(): Promise<GitHubRelease[]> {
  try {
    const res = await githubFetch(`${RELEASES_API}?per_page=30`);
    if (!res.ok) return [];
    // SAFETY: GitHub's releases endpoint always returns an array of releases with these fields.
    return (await res.json()) as GitHubRelease[];
  } catch {
    return [];
  }
}

export async function getLatestRelease(): Promise<{
  version: string | null;
  assets: ReleaseAssets;
}> {
  const release = (await getReleases())[0];
  const find = (pattern: RegExp): ReleaseFile | null => {
    const asset = release?.assets.find((a) => pattern.test(a.name));
    if (!asset) return null;
    return { href: asset.browser_download_url, megabytes: (asset.size / 1_000_000).toFixed(1) };
  };

  return {
    version: release?.tag_name ?? null,
    assets: {
      macArm: find(PATTERNS.macArm),
      macIntel: find(PATTERNS.macIntel),
      windowsExe: find(PATTERNS.windowsExe),
      windowsMsi: find(PATTERNS.windowsMsi),
      linuxAppImage: find(PATTERNS.linuxAppImage),
      linuxDeb: find(PATTERNS.linuxDeb),
      linuxRpm: find(PATTERNS.linuxRpm),
    },
  };
}
