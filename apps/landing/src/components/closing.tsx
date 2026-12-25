import { DownloadButton } from "@/components/download-button";
import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";
import type { ReleaseAssets } from "@/lib/releases";

export function Closing({ assets }: { assets: ReleaseAssets }) {
  const { closing, hero } = getMessages();

  return (
    <section className="bg-primary text-primary-foreground">
      <Reveal className="frame py-24 sm:py-32 lg:py-44">
        <h2 className="hero-title">{closing.title}</h2>
        <div className="mt-8 flex flex-col gap-8 lg:mt-12 lg:flex-row lg:items-center lg:justify-between">
          <p className="max-w-[44ch] text-lg text-pretty">{closing.text}</p>
          <DownloadButton assets={assets} labels={hero.download} variant="secondary" />
        </div>
      </Reveal>
    </section>
  );
}
