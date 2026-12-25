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
    <section className="bg-foreground text-background">
      <Reveal className="frame grid gap-12 py-20 sm:py-28 lg:grid-cols-12 lg:gap-8 lg:py-36">
        <div className="lg:col-span-5">
          <h2 className="section-title">{weight.title}</h2>
          <p className="mt-6 max-w-[40ch] text-lg text-pretty">{weight.text}</p>
        </div>
        <dl className="flex flex-col gap-6 lg:col-span-7 lg:gap-4">
          {figures.map(({ value, caption }) => (
            <div
              key={caption}
              className="grid grid-cols-[2.1em_1fr] items-baseline gap-x-4 sm:gap-x-8 text-[clamp(2.6rem,7.1vw,7.25rem)] leading-none font-semibold tracking-tighter tabular-nums"
            >
              <dd>{value}</dd>
              <dt className="max-w-[26ch] text-base leading-snug font-normal tracking-normal sm:text-lg">
                {caption}
              </dt>
            </div>
          ))}
        </dl>
      </Reveal>
    </section>
  );
}
