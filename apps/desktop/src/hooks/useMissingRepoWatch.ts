import { useEffect } from "react";
import { useRepoStore } from "@/store/useRepoStore";

// A folder that is gone can't be watched, so noticing it come back (a remounted drive) takes
// asking. Each check is a local stat per repo.
const CHECK_INTERVAL_MS = 3_000;

export function useMissingRepoWatch() {
  const refreshMissing = useRepoStore((s) => s.refreshMissing);
  useEffect(() => {
    const check = () => void refreshMissing();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [refreshMissing]);
}
