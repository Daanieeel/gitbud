import { cn } from "@gitbud/ui/utils";
import { ProductShot } from "@/components/product-shot";
import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";

export function FeatureCells() {
  const { cells } = getMessages();

  return (
    <section className="frame">
      <h2 className="section-title">{cells.title}</h2>
      <Reveal className="mt-10 grid gap-2 md:grid-cols-2 lg:mt-14 lg:grid-cols-3">
        {cells.items.map((item, i) => {
          // Text and picture swap places from cell to cell, a checkerboard on three columns.
          const pictureFirst = i % 2 === 1;
          return (
            <article
              key={item.shot}
              className={cn(
                "tone group flex h-[27rem] flex-col justify-between overflow-hidden rounded-xl",
                pictureFirst && "lg:flex-col-reverse",
              )}
            >
              <div className="p-6">
                <h3 className="text-2xl font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-2 max-w-[38ch] text-pretty">{item.text}</p>
              </div>
              <div
                data-ui
                className={cn(
                  "cell-shot ml-6 min-h-0 flex-1 overflow-hidden rounded-tl-lg",
                  pictureFirst && "lg:rounded-tl-none lg:rounded-bl-lg",
                )}
              >
                <ProductShot name={item.shot} alt={item.title} className="w-[34rem] max-w-none" />
              </div>
            </article>
          );
        })}
      </Reveal>
    </section>
  );
}
