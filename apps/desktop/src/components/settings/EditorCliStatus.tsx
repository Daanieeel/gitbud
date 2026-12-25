import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckIcon, DownloadIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { installEditorCli } from "@/lib/openInEditor";
import { queryKeys } from "@/lib/queryKeys";
import { api } from "@/lib/tauri";
import type { EditorCliState } from "@/lib/types";

const LABELS = {
  installed: () => "Editor CLI installed",
  missing: () => "Editor CLI not installed",
  "app-missing": (name) => `${name} doesn't seem to be installed`,
  unsupported: (name) => `${name} is not available on this platform`,
} satisfies Record<EditorCliState, (name: string) => string>;

/** Whether the chosen editor's command-line launcher is there, with the install next to it. */
export function EditorCliStatus({ editorId }: { editorId: string }) {
  const { data: status } = useQuery({
    queryKey: queryKeys.editorCli(editorId),
    queryFn: () => api.getEditorCliStatus(editorId),
    // The user may install the editor or its CLI while the app is in the background.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const install = useMutation({ mutationFn: () => installEditorCli(editorId) });

  if (!status) return null;
  const installed = status.state === "installed";

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        className={`flex items-center gap-1.5 ${installed ? "text-positive" : "text-caution"}`}
        role="status"
      >
        {installed ? (
          <CheckIcon className="size-3.5 shrink-0" />
        ) : (
          <TriangleAlertIcon className="size-3.5 shrink-0" />
        )}
        {LABELS[status.state](status.editor_name)}
      </span>
      {status.state === "missing" && (
        <Button
          size="sm"
          variant="secondary"
          disabled={install.isPending}
          onClick={() => install.mutate()}
        >
          {install.isPending ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <DownloadIcon className="size-3.5" />
          )}
          {install.isPending ? "Installing…" : `Install '${status.command}' CLI`}
        </Button>
      )}
    </div>
  );
}
