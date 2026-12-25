import { useState } from "react";
import { GitBranchIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@gitbud/ui/button";
import { api } from "@/lib/tauri";
import type { PullRequest } from "@/lib/types";

interface ConflictNoticeProps {
  repoPath: string;
  pr: PullRequest;
  title: string;
  detail: string;
}

/** A conflicted PR, explained the same way everywhere it shows up, with the one next step that
 * works from here: getting the branch locally to resolve it. */
export function ConflictNotice({ repoPath, pr, title, detail }: ConflictNoticeProps) {
  const [checkingOut, setCheckingOut] = useState(false);

  const checkout = async () => {
    setCheckingOut(true);
    try {
      const branch = await api.checkoutPullRequestBranch(
        repoPath,
        pr.number,
        pr.head_ref,
        pr.head_sha,
      );
      toast.success(`Checked out ${branch}. Merge ${pr.base_ref} into it to resolve.`);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-md bg-destructive/10 p-2">
      <div className="flex gap-2">
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 text-left">
          <div className="text-sm font-medium text-destructive">{title}</div>
          <p className="text-xs text-muted-foreground">
            {detail} Check out the branch, merge {pr.base_ref} into it, resolve the conflicts and
            push.
          </p>
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        disabled={checkingOut}
        onClick={() => void checkout()}
      >
        <GitBranchIcon className="size-3.5" />
        {checkingOut ? "Checking out…" : "Checkout branch"}
      </Button>
    </div>
  );
}
