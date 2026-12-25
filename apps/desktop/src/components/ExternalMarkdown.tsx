import type { MouseEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Markdown } from "@gitbud/ui/markdown";

/** A link in rendered markdown would navigate the app's own webview away, so hand web links to
 * the browser and ignore everything else. */
function openLink(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest("a") : null;
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute("href") ?? "";
  if (/^(https?:|mailto:)/i.test(href)) void openUrl(href);
}

export function ExternalMarkdown({ content }: { content: string }) {
  return (
    <div onClick={openLink} onAuxClick={openLink}>
      <Markdown content={content} />
    </div>
  );
}
