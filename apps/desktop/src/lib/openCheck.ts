import { openUrl } from "@tauri-apps/plugin-opener";
import type { CheckRun } from "./types";

/** `https://host/owner/repo/actions/runs/1/job/2` or `https://host/owner/repo/runs/3`. */
const GITHUB_CHECK =
  /^https?:\/\/[^/]+\/[^/]+\/[^/]+\/(?:actions\/runs\/\d+\/jobs?|runs)\/\d+\/?(?:[?#].*)?$/;

export function isGitHubCheckUrl(url: string): boolean {
  return GITHUB_CHECK.test(url);
}

/** Shows a check in-app. A legacy commit status links to its own service (or nowhere), which only
 * a browser can show. */
export function openCheck(run: CheckRun, showDetail: (run: CheckRun) => void) {
  if (isGitHubCheckUrl(run.html_url)) showDetail(run);
  else if (run.html_url) void openUrl(run.html_url);
}
