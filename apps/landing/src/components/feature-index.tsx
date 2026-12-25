"use client";

import { useState } from "react";
import { cn } from "@gitbud/ui/utils";
import { getMessages } from "@/i18n/get-messages";

export function FeatureIndex() {
  const { index } = getMessages();
  const [active, setActive] = useState(0);

  return (
    <div>
      <h2 className="section-title">{index.title}</h2>
      <div className="mt-10 grid gap-6 lg:mt-14 lg:grid-cols-12 lg:gap-8">
        <div
          className="flex flex-wrap gap-1.5 self-start lg:col-span-3 lg:flex-col"
          role="group"
          aria-label={index.title}
        >
          {index.groups.map((group, i) => (
            <button
              key={group.label}
              type="button"
              aria-pressed={i === active}
              onClick={() => setActive(i)}
              className={cn(
                "focus-ring flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-4 py-2.5 text-left text-base font-medium transition-colors lg:py-4 lg:text-lg",
                i === active ? "bg-foreground text-background" : "tone hover:bg-foreground/12",
              )}
            >
              {group.label}
              <span className="hidden text-base font-normal tabular-nums lg:inline">
                {group.items.length}
              </span>
            </button>
          ))}
        </div>
        <div className="grid lg:col-span-9">
          {/* All groups share one cell, so the page keeps its height, and stay in the markup. */}
          {index.groups.map((group, i) => (
            <dl
              key={group.label}
              inert={i !== active}
              className={cn(
                "shot-layer col-start-1 row-start-1 flex flex-col gap-1",
                i === active && "is-active",
              )}
            >
              {group.items.map(([name, text]) => (
                <div
                  key={name}
                  className="odd:tone hover:bg-foreground/10 grid items-baseline gap-x-8 gap-y-1 rounded-md px-4 py-4 transition-colors sm:grid-cols-[14rem_1fr] sm:px-5"
                >
                  <dt className="text-lg font-semibold tracking-tight">{name}</dt>
                  <dd className="text-pretty">{text}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      </div>
    </div>
  );
}
