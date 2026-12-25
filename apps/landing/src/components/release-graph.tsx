"use client";

import { useState } from "react";
import { cn } from "@gitbud/ui/utils";
import { getMessages } from "@/i18n/get-messages";
import { RELEASE_BRANCHES, RELEASE_PR_URL } from "@/lib/release-history";

const LANES = [
  { line: "bg-accent-blue", edge: "border-accent-blue" },
  { line: "bg-accent-green", edge: "border-accent-green" },
  { line: "bg-accent-yellow", edge: "border-accent-yellow" },
  { line: "bg-accent-pink", edge: "border-accent-pink" },
  { line: "bg-accent-purple", edge: "border-accent-purple" },
];

/** The release drawn as its own history: main runs down the left, each branch leaves it, collects
 * its commits and comes back. */
export function ReleaseGraph() {
  const { release } = getMessages();
  const [current, setCurrent] = useState<string | null>(null);

  return (
    <div>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-12 lg:items-end">
        <h2 className="section-title lg:col-span-7">{release.title}</h2>
        <p className="text-lg text-pretty lg:col-span-5">{release.text}</p>
      </div>
      <ol className="graph mt-12 lg:mt-16">
        {RELEASE_BRANCHES.map((branch, lane) => {
          const shown = branch.commits.find((c) => c.sha === current) ?? branch.commits[0];
          const active = shown.sha === current;
          return (
            <li
              key={branch.title}
              className="graph-branch grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-12"
            >
              <div className="lg:col-span-4">
                <h3 className="text-2xl font-semibold tracking-tight">{branch.title}</h3>
                <p className="mt-2 max-w-[40ch] text-pretty">{branch.text}</p>
              </div>
              <div className="lg:col-span-8">
                <div className={cn("graph-lane", LANES[lane].edge)}>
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
                      <span className={cn("graph-dot", LANES[lane].line)} />
                    </a>
                  ))}
                </div>
                <p
                  className={cn(
                    "mt-3 min-h-[1lh] transition-opacity sm:pl-10",
                    !active && "opacity-70",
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
