"use client";

import { useState } from "react";
import { cn } from "@gitbud/ui/utils";
import { ProductShot } from "@/components/product-shot";
import { getMessages } from "@/i18n/get-messages";

export function Showcase() {
  const { showcase } = getMessages();
  const [active, setActive] = useState(0);

  return (
    <div>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-12 lg:items-end">
        <h2 className="section-title lg:col-span-7">{showcase.title}</h2>
        <p className="lead min-h-[3lh] lg:min-h-[2lh] lg:col-span-5" aria-live="polite">
          {showcase.tabs[active].text}
        </p>
      </div>
      <div
        className="mt-8 -mx-1 flex max-w-full gap-1 overflow-x-auto p-1"
        role="group"
        aria-label={showcase.title}
      >
        {showcase.tabs.map((tab, i) => (
          <button
            key={tab.shot}
            type="button"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            className={cn(
              "focus-ring shrink-0 cursor-pointer rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
              i === active
                ? "bg-foreground/10 border-foreground/15"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="window mt-4">
        {/* Every view stays in the same cell, so switching never moves the page. */}
        <div className="grid" data-ui>
          {showcase.tabs.map((tab, i) => (
            <div
              key={tab.shot}
              aria-hidden={i !== active}
              className={cn("shot-layer col-start-1 row-start-1", i === active && "is-active")}
            >
              <ProductShot
                name={tab.shot}
                alt={`GitBud, ${tab.label}: ${tab.text}`}
                className="w-full rounded-[10px]"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
