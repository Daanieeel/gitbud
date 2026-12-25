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
        <div className="divide-y divide-[var(--edge)] lg:col-span-7 lg:col-start-6">
          {faq.items.map((item, i) => (
            <details key={item.q} name="faq" open={i === 0} className="group">
              <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-6 item-title rounded-md py-5 [&::-webkit-details-marker]:hidden">
                {item.q}
                <PlusIcon className="text-muted-foreground size-4 shrink-0 transition-transform duration-300 group-open:rotate-45" />
              </summary>
              <p className="lead max-w-[62ch] pb-6">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
