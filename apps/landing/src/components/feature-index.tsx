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
                "focus-ring flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-3 py-2 text-left text-[0.9375rem] font-medium transition-colors",
                i === active ? "bg-foreground/8" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {group.label}
              <span className="text-muted-foreground hidden text-sm font-normal tabular-nums lg:inline">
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
                "shot-layer col-start-1 row-start-1 divide-y divide-[var(--edge)] self-start",
                i === active && "is-active",
              )}
            >
              {group.items.map(([name, text]) => (
                <div
                  key={name}
                  className="grid items-baseline gap-x-8 gap-y-0.5 py-4 first:pt-2 sm:grid-cols-[13rem_1fr]"
                >
                  <dt className="item-title text-[0.9375rem]">{name}</dt>
                  <dd className="lead text-[0.9375rem]">{text}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
      </div>
    </div>
  );
}
