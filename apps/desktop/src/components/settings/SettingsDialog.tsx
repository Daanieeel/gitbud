import { useState } from "react";
import {
  CodeIcon,
  ColumnsIcon,
  GitBranchIcon,
  HardDriveIcon,
  PanelLeftIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  UsersRoundIcon,
} from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@gitbud/ui/dialog";
import { Input } from "@gitbud/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@gitbud/ui/tooltip";
import { cn } from "@gitbud/ui/utils";
import { VisibleSettingsContext } from "./layout";
import { AccountsPage } from "./pages/AccountsPage";
import { AdvancedPage } from "./pages/AdvancedPage";
import { DiffPage } from "./pages/DiffPage";
import { GeneralPage } from "./pages/GeneralPage";
import { GitPage } from "./pages/GitPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { SidebarPage } from "./pages/SidebarPage";
import { StoragePage } from "./pages/StoragePage";
import {
  NAV_GROUPS,
  PAGE_ORDER,
  PAGES,
  settingEntry,
  searchSettings,
  type SettingsPageId,
} from "./settingsIndex";

const PAGE_VIEWS = {
  general: { icon: SettingsIcon, View: GeneralPage },
  sidebar: { icon: PanelLeftIcon, View: SidebarPage },
  diff: { icon: ColumnsIcon, View: DiffPage },
  git: { icon: GitBranchIcon, View: GitPage },
  integrations: { icon: CodeIcon, View: IntegrationsPage },
  accounts: { icon: UsersRoundIcon, View: AccountsPage },
  storage: { icon: HardDriveIcon, View: StoragePage },
  advanced: { icon: SlidersHorizontalIcon, View: AdvancedPage },
} satisfies Record<SettingsPageId, { icon: typeof SettingsIcon; View: React.FC }>;

const ARROW_STEPS = new Map([
  ["ArrowUp", -1],
  ["ArrowDown", 1],
]);

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const [page, setPage] = useState<SettingsPageId>("general");
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  const matches = searching ? searchSettings(query) : null;
  const shownPages = matches
    ? PAGE_ORDER.filter((id) => [...matches].some((setting) => settingEntry(setting).page === id))
    : [page];

  const showPage = (id: SettingsPageId) => {
    setPage(id);
    setQuery("");
  };

  const handleArrows = (event: React.KeyboardEvent<HTMLElement>) => {
    const step = ARROW_STEPS.get(event.key);
    if (!step) return;
    event.preventDefault();
    const next =
      PAGE_ORDER[(PAGE_ORDER.indexOf(page) + step + PAGE_ORDER.length) % PAGE_ORDER.length];
    showPage(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-page="${next}"]`)?.focus();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange(next);
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="flex h-[85vh] max-h-[48rem] max-w-5xl gap-0 overflow-hidden p-0"
        // Escape first leaves the search, then the dialog.
        onEscapeKeyDown={(event) => {
          if (!query) return;
          event.preventDefault();
          setQuery("");
        }}
      >
        <nav
          aria-label="Settings pages"
          onKeyDown={handleArrows}
          className="flex w-13 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-muted/40 p-2 sm:w-52"
        >
          <DialogTitle className="px-2 pt-2 text-ui max-sm:sr-only">Settings</DialogTitle>
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="flex flex-col gap-0.5">
              <span className="px-2 py-1 text-xs text-muted-foreground max-sm:sr-only">
                {group.label}
              </span>
              {group.pages.map((id) => {
                const { icon: Icon } = PAGE_VIEWS[id];
                const current = !searching && page === id;
                return (
                  <Tooltip key={id}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        data-page={id}
                        aria-label={PAGES[id].title}
                        aria-current={current ? "page" : undefined}
                        className={cn(
                          "justify-start max-sm:justify-center max-sm:px-0",
                          current && "bg-accent",
                        )}
                        onClick={() => showPage(id)}
                      >
                        <Icon className="size-4" />
                        <span className="max-sm:hidden">{PAGES[id].title}</span>
                      </Button>
                    </TooltipTrigger>
                    {/* Only the icon-only narrow layout needs the name spelled out. */}
                    <TooltipContent side="right" className="sm:hidden">
                      {PAGES[id].title}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="border-b py-2.5 pr-12 pl-4">
            <div className="relative max-w-xs">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Search settings"
                placeholder="Search settings…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-8"
              />
            </div>
          </div>
          {/* Keyed so a page starts at its top. */}
          <div key={searching ? "search" : page} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto flex max-w-2xl flex-col gap-8 p-4 sm:p-6">
              <VisibleSettingsContext.Provider value={matches}>
                {shownPages.length === 0 && (
                  <p className="text-center text-sm text-muted-foreground" role="status">
                    No settings match "{query.trim()}".
                  </p>
                )}
                {shownPages.map((id) => {
                  const { View } = PAGE_VIEWS[id];
                  return (
                    <div key={id} className="flex flex-col gap-4">
                      <header className="flex flex-col gap-1">
                        <h2 className="text-lg font-semibold">
                          {searching ? (
                            <Button variant="linkMuted" size="sm" onClick={() => showPage(id)}>
                              {PAGES[id].title}
                            </Button>
                          ) : (
                            PAGES[id].title
                          )}
                        </h2>
                        {!searching && (
                          <p className="text-sm text-muted-foreground">{PAGES[id].description}</p>
                        )}
                      </header>
                      <View />
                    </div>
                  );
                })}
              </VisibleSettingsContext.Provider>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
