import { ExternalLinkIcon } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@gitbud/ui/button";
import { ExternalMarkdown } from "@/components/ExternalMarkdown";
import type { CheckAnnotation, CheckDetail } from "@/lib/types";

const NOTICE = { label: "Notice", className: "text-primary" };

const LEVEL_TONE = new Map([
  ["failure", { label: "Error", className: "text-destructive" }],
  ["warning", { label: "Warning", className: "text-caution" }],
  ["notice", NOTICE],
]);

function Annotation({ annotation }: { annotation: CheckAnnotation }) {
  const tone = LEVEL_TONE.get(annotation.level ?? "") ?? NOTICE;
  const lines =
    annotation.end_line > annotation.start_line
      ? `${annotation.start_line} to ${annotation.end_line}`
      : annotation.start_line;
  return (
    <li className="rounded-md border border-border p-2">
      <div className="flex flex-wrap items-baseline gap-2 text-xs">
        <span className={`font-medium ${tone.className}`}>{tone.label}</span>
        <span className="font-mono break-all">{annotation.path}</span>
        <span className="text-muted-foreground">line {lines}</span>
      </div>
      {annotation.title && <p className="mt-1 text-sm font-medium">{annotation.title}</p>}
      {annotation.message && (
        <p className="mt-1 text-sm break-words whitespace-pre-wrap">{annotation.message}</p>
      )}
    </li>
  );
}

/** What a check from another app reports: its output and annotations, with a link out. */
export function CheckReportView({ report }: { report: NonNullable<CheckDetail["report"]> }) {
  const empty = !report.title && !report.summary && !report.text && report.annotations.length === 0;
  const hidden = report.annotations_total - report.annotations.length;
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Reported by {report.provider_name ?? "another app"}. Steps and logs are not available
            here.
          </p>
          {report.external_url && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void openUrl(report.external_url!)}
            >
              <ExternalLinkIcon />
              Open details
            </Button>
          )}
        </div>
        {empty && <p className="text-sm text-muted-foreground">This check has no output.</p>}
        {report.title && <h3 className="text-sm font-semibold">{report.title}</h3>}
        {report.summary && <ExternalMarkdown content={report.summary} />}
        {report.text && <ExternalMarkdown content={report.text} />}
        {report.annotations.length > 0 && (
          <ul className="flex flex-col gap-2">
            {report.annotations.map((a, i) => (
              <Annotation key={i} annotation={a} />
            ))}
          </ul>
        )}
        {hidden > 0 && (
          <p className="text-xs text-muted-foreground">
            {hidden} more annotations are not shown, see the check on GitHub.
          </p>
        )}
      </div>
    </div>
  );
}
