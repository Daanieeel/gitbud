import { PlusIcon } from "lucide-react";
import { getMessages } from "@/i18n/get-messages";

export function Faq() {
  const { faq } = getMessages();

  return (
    <section id="questions" className="frame scroll-mt-24">
      <div className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <h2 className="section-title lg:sticky lg:top-28">{faq.title}</h2>
        </div>
        <div className="flex flex-col gap-2 lg:col-span-8">
          {faq.items.map((item, i) => (
            <details
              key={item.q}
              name="faq"
              open={i === 0}
              className="tone open:bg-primary open:text-primary-foreground group rounded-xl transition-colors"
            >
              <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-6 rounded-xl px-6 py-5 text-lg font-semibold tracking-tight [&::-webkit-details-marker]:hidden">
                {item.q}
                <PlusIcon className="size-5 shrink-0 transition-transform duration-300 group-open:rotate-45" />
              </summary>
              <p className="max-w-[60ch] px-6 pb-6 text-lg text-pretty">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
