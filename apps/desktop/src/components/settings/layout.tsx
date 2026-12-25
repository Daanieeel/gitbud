import { createContext, useContext, useId } from "react";
import { cn } from "@gitbud/ui/utils";
import { settingEntry, type SettingId } from "./settingsIndex";

/** The settings a search left over, `null` while not searching. */
export const VisibleSettingsContext = createContext<ReadonlySet<SettingId> | null>(null);

function useIsVisible() {
  const visible = useContext(VisibleSettingsContext);
  return (id: SettingId) => visible === null || visible.has(id);
}

interface SettingsCardProps {
  /** The settings inside, so the card goes away when a search hides all of them. */
  ids: SettingId[];
  title?: string;
  tone?: "default" | "danger";
  children: React.ReactNode;
}

export function SettingsCard({ ids, title, tone = "default", children }: SettingsCardProps) {
  const isVisible = useIsVisible();
  if (!ids.some(isVisible)) return null;
  return (
    <section className="flex flex-col gap-2">
      {title && (
        <h3
          className={cn(
            "text-xs font-medium",
            tone === "danger" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {title}
        </h3>
      )}
      <div
        className={cn(
          "divide-y divide-border rounded-lg border bg-card",
          tone === "danger" && "border-destructive/40",
        )}
      >
        {children}
      </div>
    </section>
  );
}

interface SettingRowProps {
  id: SettingId;
  /** The control, to the right of the texts (below them in a narrow window). */
  children?: React.ReactNode;
  /** Full width content under the row. */
  below?: React.ReactNode;
}

export function SettingRow({ id, children, below }: SettingRowProps) {
  const isVisible = useIsVisible();
  const titleId = useId();
  if (!isVisible(id)) return null;
  const { title, description } = settingEntry(id);
  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span id={titleId} className="text-ui font-medium">
            {title}
          </span>
          {description && <span className="text-xs text-muted-foreground">{description}</span>}
        </div>
        {children && (
          <div
            role="group"
            aria-labelledby={titleId}
            className="flex min-w-0 shrink-0 items-center gap-2 sm:justify-end"
          >
            {children}
          </div>
        )}
      </div>
      {below}
    </div>
  );
}
