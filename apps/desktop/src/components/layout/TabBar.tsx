import {
  CircleDotIcon,
  FileDiffIcon,
  GitPullRequestIcon,
  HistoryIcon,
  TagIcon,
  EyeOffIcon,
} from "lucide-react";
import { useRepoStore } from "@/store/useRepoStore";
import { useStatus } from "@/hooks/queries/useRepoStatus";
import { StashPanel } from "@/components/changes/StashPanel";
import { cn } from "@gitbud/ui/utils";

const TABS = [
  { key: "changes", label: "Changes", icon: FileDiffIcon },
  { key: "history", label: "History", icon: HistoryIcon },
  { key: "pulls", label: "Pull Requests", icon: GitPullRequestIcon },
  { key: "issues", label: "Issues", icon: CircleDotIcon },
  { key: "releases", label: "Releases", icon: TagIcon },
  { key: "gitignore", label: ".gitignore", icon: EyeOffIcon },
] as const;

export function TabBar() {
  const activeTab = useRepoStore((s) => s.activeTab);
  const setActiveTab = useRepoStore((s) => s.setActiveTab);
  const repoPath = useRepoStore((s) => s.selectedRepo);
  const { data: status } = useStatus(repoPath);
  const hasChanges = (status?.files.length ?? 0) > 0;

  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 pt-1">
      {TABS.map((tab) => (
        <button
          key={tab.key}
          onClick={() => setActiveTab(tab.key)}
          className={cn(
            // The underline sits on the bar's hairline (`-mb-px`) rather than above it.
            "-mb-px flex h-9 items-center gap-1.5 rounded-t-sm border-b-2 border-transparent px-2.5 text-ui font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring",
            activeTab === tab.key && "border-primary text-foreground",
          )}
        >
          <tab.icon className="size-3.5" />
          {tab.label}
        </button>
      ))}
      <div className="flex-1" />
      <StashPanel hasChanges={hasChanges} />
    </div>
  );
}
