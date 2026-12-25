"use client";

import { useState, type ReactNode } from "react";
import { CheckIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { cn } from "@gitbud/ui/utils";

type Side = "mine" | "theirs";

interface HeadlineConflictProps {
  mine: string;
  theirs: string;
  invite: string;
  saved: string;
  /** What stands between the headline and the editor. */
  children: ReactNode;
}

const SIDES: { side: Side; label: string }[] = [
  { side: "mine", label: "Mine" },
  { side: "theirs", label: "Theirs" },
];

/** Longer lines would push the headline past two rows on a phone. */
const MAX_LENGTH = 32;

/** The page's headline is a merge conflict, and this is GitBud's editor for it: what stands in the
 * result is what the headline says. */
export function HeadlineConflict({ mine, theirs, invite, saved, children }: HeadlineConflictProps) {
  const texts = { mine, theirs } satisfies Record<Side, string>;
  const [result, setResult] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const headline = result?.trim() || mine;
  const picked = SIDES.find(({ side }) => texts[side] === result)?.side;

  const choose = (text: string) => {
    setResult(text);
    setDone(false);
  };

  return (
    <>
      <h1 className="hero-title" aria-live="polite">
        <span key={picked ?? "own"} className="hero-swap">
          {headline}
        </span>
      </h1>
      {children}
      <div className="mt-14 sm:mt-20">
        <p className="text-sm font-medium text-pretty" role="status">
          {done ? saved : invite}
        </p>
        <div data-ui className="window mt-4 backdrop-blur-xl">
          <div className="bg-popover text-popover-foreground overflow-hidden rounded-[10px] text-ui">
            <div className="border-border flex flex-wrap items-center gap-2 border-b px-3 py-2.5 sm:px-4">
              <span className="mr-2 hidden font-medium sm:inline">Merge headline.html</span>
              <span
                className={cn(
                  "flex items-center gap-1.5 text-xs font-medium",
                  result === null ? "text-destructive" : "text-positive",
                )}
              >
                {result === null ? (
                  <TriangleAlertIcon className="size-3.5" />
                ) : (
                  <CheckIcon className="size-3.5" />
                )}
                {result === null ? "1 unresolved" : "0 unresolved"}
              </span>
              {SIDES.map(({ side, label }) => (
                <Button
                  key={side}
                  size="sm"
                  variant={picked === side ? "default" : "secondary"}
                  aria-pressed={picked === side}
                  onClick={() => choose(texts[side])}
                >
                  {label}
                </Button>
              ))}
              <div className="ml-auto flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Start over"
                  disabled={result === null}
                  onClick={() => {
                    setResult(null);
                    setDone(false);
                  }}
                >
                  <RotateCcwIcon />
                </Button>
                <Button size="sm" disabled={result === null || done} onClick={() => setDone(true)}>
                  <CheckIcon />
                  {done ? "Resolved" : "Save and resolve"}
                </Button>
              </div>
            </div>
            <div className="grid sm:grid-cols-2">
              {SIDES.map(({ side, label }) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => choose(texts[side])}
                  className="border-border hover:bg-foreground/4 focus-ring cursor-pointer border-b text-left transition-colors sm:odd:border-r"
                >
                  <span className="text-muted-foreground block px-3 py-2 text-xs font-medium sm:px-4">
                    {label}
                  </span>
                  <code className="block rounded-none bg-transparent px-0 pt-0 pb-3 text-xs leading-6 sm:text-ui">
                    <CodeLine n={1}>{"<h1>"}</CodeLine>
                    <CodeLine
                      n={2}
                      conflict={result === null}
                      dim={result !== null && picked !== side}
                    >
                      {`  ${texts[side]}`}
                    </CodeLine>
                    <CodeLine n={3}>{"</h1>"}</CodeLine>
                  </code>
                </button>
              ))}
            </div>
            <label className="block pb-5">
              <span className="text-muted-foreground block px-3 py-2 text-xs font-medium sm:px-4">
                Result
              </span>
              <code className="block rounded-none bg-transparent p-0 text-xs leading-6 sm:text-ui">
                <CodeLine n={1}>{"<h1>"}</CodeLine>
                <span className="flex">
                  <LineNumber n={2} />
                  <input
                    value={result ?? ""}
                    maxLength={MAX_LENGTH}
                    placeholder="Pick a side, or type your own"
                    autoComplete="off"
                    onChange={(e) => choose(e.target.value)}
                    className="placeholder:text-muted-foreground bg-primary/8 focus:bg-primary/14 mr-3 min-w-0 flex-1 rounded-sm px-3 text-base outline-none sm:mr-4 sm:text-ui"
                  />
                </span>
                <CodeLine n={3}>{"</h1>"}</CodeLine>
              </code>
            </label>
          </div>
        </div>
      </div>
    </>
  );
}

function LineNumber({ n }: { n: number }) {
  return (
    <span className="text-muted-foreground/70 w-9 shrink-0 pr-3 text-right select-none sm:w-12">
      {n}
    </span>
  );
}

function CodeLine({
  n,
  conflict = false,
  dim = false,
  children,
}: {
  n: number;
  conflict?: boolean;
  dim?: boolean;
  children: string;
}) {
  return (
    <span
      className={cn("flex transition-colors", conflict && "bg-destructive/15", dim && "opacity-45")}
    >
      <LineNumber n={n} />
      <span className="min-w-0 whitespace-pre-wrap">{children}</span>
    </span>
  );
}
