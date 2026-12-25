import { ProductShot } from "@/components/product-shot";
import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";

export function FeatureCells() {
  const { cells } = getMessages();

  return (
    <section className="frame">
      <h2 className="section-title">{cells.title}</h2>
      <Reveal className="mt-10 grid gap-4 md:grid-cols-2 lg:mt-14 lg:grid-cols-3">
        {cells.items.map((item) => (
          <article key={item.shot} className="panel group flex h-[25rem] flex-col overflow-hidden">
            <div data-ui className="cell-shot min-h-0 flex-1 overflow-hidden pt-6 pl-6">
              <ProductShot name={item.shot} alt={item.title} className="w-[34rem] max-w-none" />
            </div>
            <div className="p-6 pt-4">
              <h3 className="item-title">{item.title}</h3>
              <p className="lead mt-1 text-[0.9375rem]">{item.text}</p>
            </div>
          </article>
        ))}
      </Reveal>
    </section>
  );
}
