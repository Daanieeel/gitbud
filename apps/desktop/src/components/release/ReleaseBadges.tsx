import { Badge } from "@gitbud/ui/badge";
import type { Release } from "@/lib/types";

export function ReleaseBadges({ release }: { release: Release }) {
  return (
    <>
      {release.latest && (
        <Badge size="sm" variant="positive">
          Latest
        </Badge>
      )}
      {release.prerelease && (
        <Badge size="sm" variant="neutral">
          Pre-release
        </Badge>
      )}
      {release.draft && (
        <Badge size="sm" variant="outline">
          Draft
        </Badge>
      )}
    </>
  );
}
