import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleCheckIcon, EyeOffIcon, FlaskConicalIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Input } from "@gitbud/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { api } from "@/lib/tauri";
import { queryKeys } from "@/lib/queryKeys";

/** Asks git itself, so nested ignore files and the global excludes count too. */
export function PathTester({ repoPath }: { repoPath: string }) {
  const [path, setPath] = useState("");
  const trimmed = path.trim();
  const { data, error } = useQuery({
    queryKey: [...queryKeys.repo(repoPath), "check-ignore", trimmed],
    queryFn: () => api.checkIgnore(repoPath, trimmed),
    enabled: trimmed !== "",
    retry: false,
    gcTime: 0,
  });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary">
          <FlaskConicalIcon />
          Test a path
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2 p-3">
        <p className="text-xs text-muted-foreground">Check whether git ignores a file, and why.</p>
        <Input
          aria-label="Test a path"
          placeholder="src/debug.log"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          className="font-mono"
        />
        {trimmed !== "" && error && (
          <span className="text-xs text-destructive">{String(error)}</span>
        )}
        {trimmed !== "" && data && (
          <span role="status" className="flex flex-wrap items-center gap-1.5 text-xs">
            {data.ignored ? (
              <EyeOffIcon className="size-3.5 text-caution" />
            ) : (
              <CircleCheckIcon className="size-3.5 text-positive" />
            )}
            {data.ignored ? "Ignored" : "Not ignored"}
            {data.pattern !== null && (
              <span className="text-muted-foreground">
                by <code className="font-mono text-foreground">{data.pattern}</code> in{" "}
                {data.source}, line {data.line}
              </span>
            )}
            {data.tracked && (
              <span className="flex items-center gap-1 text-warning">
                <TriangleAlertIcon className="size-3.5" />
                tracked, so git keeps following it
              </span>
            )}
          </span>
        )}
      </PopoverContent>
    </Popover>
  );
}
