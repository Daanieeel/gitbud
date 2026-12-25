"use client";

import { useState } from "react";
import { cn } from "@gitbud/ui/utils";
import { getMessages } from "@/i18n/get-messages";
import { RELEASE_BRANCHES, RELEASE_PR_URL } from "@/lib/release-history";

const LANES = [
  "text-accent-blue",
  "text-accent-green",
  "text-accent-yellow",
  "text-accent-pink",
  "text-accent-purple",
];

/** The release drawn as its own history: main runs down the left, and each branch leaves it to
 * collect its commits. */
export function ReleaseGraph() {
  const { release } = getMessages();
  const [current, setCurrent] = useState<string | null>(null);

  return (
    <div>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-12 lg:items-end">
        <h2 className="section-title lg:col-span-7">{release.title}</h2>
        <p className="lead lg:col-span-5">{release.text}</p>
      </div>
      <ol className="graph mt-12 lg:mt-16">
        {RELEASE_BRANCHES.map((branch, lane) => {
          const shown = branch.commits.find((c) => c.sha === current) ?? branch.commits[0];
          const active = shown.sha === current;
          return (
            <li
              key={branch.title}
              className={cn(
                "graph-branch grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-12",
                LANES[lane],
              )}
            >
              <div className="text-foreground lg:col-span-4">
                <h3 className="item-title">{branch.title}</h3>
                <p className="lead mt-1 max-w-[40ch] text-[0.9375rem]">{branch.text}</p>
              </div>
              <div className="lg:col-span-8">
                <div className="graph-lane">
                  {branch.commits.map((commit) => (
                    <a
                      key={commit.sha}
                      href={`${RELEASE_PR_URL}/commits/${commit.sha}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={commit.message}
                      onPointerEnter={() => setCurrent(commit.sha)}
                      onFocus={() => setCurrent(commit.sha)}
                      className="graph-commit"
                    >
                      <span className="graph-dot" />
                    </a>
                  ))}
                </div>
                <p
                  className={cn(
                    "mt-2 min-h-[1lh] pl-3.5 text-sm transition-colors",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {shown.message}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
