import { useMutation, useQuery } from "@tanstack/react-query";
import { CopyIcon, DownloadIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { copyToClipboard } from "@/lib/clipboard";
import { queryKeys } from "@/lib/queryKeys";
import { api } from "@/lib/tauri";
import type { InstallableTool } from "@/lib/types";
import { firstMatch } from "@/lib/utils";

interface QuickInstallButtonProps {
  tool: InstallableTool;
  /** Called once the tool is installed and found. */
  onInstalled: () => void;
}

/** One-click install through this machine's package manager. Where GitBud can't run the install
 * itself (no package manager, or root without pkexec) it shows what to do instead. */
export function QuickInstallButton({ tool, onInstalled }: QuickInstallButtonProps) {
  const { data: plan } = useQuery({
    queryKey: queryKeys.installPlan(tool),
    queryFn: () => api.getInstallPlan(tool),
  });
  const install = useMutation({
    mutationFn: () => api.installTool(tool),
    onSuccess: (outcome) => {
      if (outcome.installed) onInstalled();
    },
  });

  if (!plan) return null;

  const manualCommand =
    install.data?.manual_command ?? (plan.automatic ? null : plan.manual_command);
  const failure = firstMatch([
    [install.error !== null, String(install.error)],
    [!!install.data?.message, install.data?.message ?? ""],
    [plan.error !== null, plan.error ?? ""],
  ]);

  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {plan.automatic && (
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
          {install.isPending ? `Installing with ${plan.manager}…` : `Install with ${plan.manager}`}
        </Button>
      )}
      {failure && (
        <p className="flex items-start gap-1.5 text-xs text-destructive" role="alert">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words whitespace-pre-wrap">{failure}</span>
        </p>
      )}
      {manualCommand && (
        <div className="flex max-w-full flex-col gap-1">
          <span className="text-xs text-muted-foreground">Run this in a terminal:</span>
          <div className="flex items-center gap-1">
            <code className="min-w-0 rounded-sm bg-muted px-2 py-1 font-mono text-xs break-all select-text">
              {manualCommand}
            </code>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="iconSm"
                  variant="ghost"
                  aria-label="Copy install command"
                  onClick={() => void copyToClipboard(manualCommand)}
                >
                  <CopyIcon className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Copy install command</TooltipContent>
            </Tooltip>
          </div>
        </div>
      )}
    </div>
  );
}
