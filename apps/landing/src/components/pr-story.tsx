"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@gitbud/ui/utils";
import { ProductShot } from "@/components/product-shot";
import { getMessages } from "@/i18n/get-messages";

/** On a wide screen the window stays put while the steps scroll past and change what it shows.
 * On a narrow one every step carries its own picture. */
export function PrStory() {
  const { story } = getMessages();
  const [active, setActive] = useState(0);
  const steps = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.find((e) => e.isIntersecting);
        if (entry) setActive(steps.current.findIndex((el) => el === entry.target));
      },
      // Whichever step crosses the middle of the screen.
      { rootMargin: "-50% 0px -50% 0px" },
    );
    steps.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <section className="frame">
      <h2 className="section-title">{story.title}</h2>
      <div className="mt-10 grid gap-8 lg:mt-0 lg:grid-cols-12">
        <ol className="flex flex-col gap-16 lg:col-span-4 lg:gap-0">
          {story.steps.map((step, i) => (
            <li
              key={step.shot}
              ref={(el) => {
                steps.current[i] = el;
              }}
              className={cn(
                "transition-opacity duration-300 lg:flex lg:min-h-[68svh] lg:flex-col lg:justify-center",
                i !== active && "lg:opacity-55",
              )}
            >
              <h3 className="item-title lg:text-xl">{step.title}</h3>
              <p className="lead mt-2 max-w-[42ch]">{step.text}</p>
              <div className="story-crop mt-6 lg:hidden" data-ui>
                <ProductShot name={step.shot} alt={step.title} className="max-w-none" />
              </div>
            </li>
          ))}
        </ol>
        <div className="hidden lg:col-span-8 lg:block">
          <div className="sticky top-[max(5.5rem,calc(50svh-19rem))] grid">
            {story.steps.map((step, i) => (
              <div
                key={step.shot}
                data-ui
                aria-hidden={i !== active}
                className={cn(
                  "story-crop shot-layer col-start-1 row-start-1",
                  i === active && "is-active",
                )}
              >
                <ProductShot name={step.shot} alt={step.title} className="max-w-none" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
