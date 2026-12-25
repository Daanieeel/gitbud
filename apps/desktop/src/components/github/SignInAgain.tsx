import { useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { useGitHubStore } from "@/store/useGitHubStore";
import { BROKEN_SIGN_IN_TEXT } from "@/lib/githubAuth";

/** The one "sign in again" state shown in place of a GitHub tab whose account token is unusable. */
export function SignInAgain({ login }: { login: string }) {
  const reason = useGitHubStore((s) => s.brokenReason);
  const reauth = useGitHubStore((s) => s.reauth);
  const [starting, setStarting] = useState(false);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-dot-grid text-center text-sm text-muted-foreground">
      <TriangleAlertIcon className="size-8 text-destructive" />
      <p className="max-w-sm">
        The GitHub token for {login} {BROKEN_SIGN_IN_TEXT[reason]}. Sign in again to keep using it.
      </p>
      <Button
        variant="secondary"
        disabled={starting}
        onClick={() => {
          setStarting(true);
          void reauth().finally(() => setStarting(false));
        }}
      >
        {starting ? "Starting sign-in…" : "Sign in again"}
      </Button>
    </div>
  );
}
