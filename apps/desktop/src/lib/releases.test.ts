import { describe, expect, test } from "bun:test";
import { compareUrl, filterReleases, formatAssetSize, previousRelease } from "./releases";
import type { Release } from "./types";

const release = (id: string, over: Partial<Release> = {}): Release => ({
  id,
  name: `Release ${id}`,
  tag: `v${id}`,
  body: null,
  author_login: "dana",
  author_avatar_url: null,
  created_at: "",
  published_at: null,
  draft: false,
  prerelease: false,
  latest: false,
  url: "",
  target: "main",
  assets: [],
  ...over,
});

const releases = [
  release("4"),
  release("3", { draft: true }),
  release("2", { prerelease: true }),
  release("1"),
];

describe("releases", () => {
  test("compares a full release with the last full one", () => {
    expect(previousRelease(releases, "4")?.id).toBe("1");
  });

  test("compares a pre-release with whatever was published before it", () => {
    expect(previousRelease(releases, "2")?.id).toBe("1");
    expect(previousRelease(releases, "1")).toBeNull();
  });

  test("builds a compare link keeping slashes in refs", () => {
    expect(compareUrl("https://x/o/r", "release/1#a", "v2")).toBe(
      "https://x/o/r/compare/release/1%23a...v2",
    );
  });

  test("formats asset sizes", () => {
    expect(formatAssetSize(0)).toBe("0 B");
    expect(formatAssetSize(2048)).toBe("2.0 KB");
    expect(formatAssetSize(3 * 1024 ** 2)).toBe("3.0 MB");
  });

  test("filters by name, tag and author", () => {
    expect(filterReleases(releases, "V2").map((r) => r.id)).toEqual(["2"]);
    expect(filterReleases(releases, "dana")).toHaveLength(4);
  });
});
