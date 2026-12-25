import type { SyntheticEvent } from "react";
import { Dialog, DialogContent, DialogTitle } from "@gitbud/ui/dialog";
import type { CheckRun } from "@/lib/types";
import { CheckDetailView } from "./CheckDetailView";

/** The dialog is portalled out of the row holding the CI badge, but React events still bubble
 * to it, which would select the row or steal arrow keys. */
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

export function CheckDetailDialog({
  repoPath,
  login,
  run,
  onClose,
}: {
  repoPath: string;
  login: string;
  run: CheckRun | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={run !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        onClick={keepInside}
        onKeyDown={keepInside}
        onContextMenu={keepInside}
        className="flex h-[80vh] max-w-4xl flex-col gap-0 p-0"
      >
        <DialogTitle className="sr-only">Check details</DialogTitle>
        {run && (
          // Leaves room for the dialog's own close button.
          <CheckDetailView
            repoPath={repoPath}
            login={login}
            checkUrl={run.html_url}
            name={run.name}
            className="[&>:first-child]:pr-12"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
