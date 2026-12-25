import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";
import type { ReleaseAssets } from "@/lib/releases";

/** Sizes of 0.5.3, for a build without access to GitHub. */
const FALLBACK = { windows: "7.2", mac: "14.9" };

export function Weight({ assets }: { assets: ReleaseAssets }) {
  const { weight } = getMessages();
  const figures = [
    { value: assets.windowsExe?.megabytes ?? FALLBACK.windows, caption: weight.windows },
    { value: assets.macArm?.megabytes ?? FALLBACK.mac, caption: weight.mac },
    { value: "50", caption: weight.memory },
    { value: "0", caption: weight.price },
  ];

  return (
    <section className="border-y border-[var(--edge)]">
      <Reveal className="frame grid gap-12 py-20 lg:grid-cols-12 lg:gap-8 lg:py-28">
        <div className="lg:col-span-5">
          <h2 className="section-title">{weight.title}</h2>
          <p className="lead mt-5 max-w-[40ch]">{weight.text}</p>
        </div>
        <dl className="flex flex-col divide-y divide-[var(--edge)] lg:col-span-6 lg:col-start-7">
          {figures.map(({ value, caption }) => (
            <div
              key={caption}
              className="grid grid-cols-[6.5rem_1fr] items-baseline gap-x-4 py-5 first:pt-0 last:pb-0 sm:grid-cols-[9rem_1fr]"
            >
              <dd className="text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
                {value}
              </dd>
              <dt className="lead max-w-[34ch]">{caption}</dt>
            </div>
          ))}
        </dl>
      </Reveal>
    </section>
  );
}
