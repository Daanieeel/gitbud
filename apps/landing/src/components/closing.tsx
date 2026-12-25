import { DownloadButton } from "@/components/download-button";
import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";
import type { ReleaseAssets } from "@/lib/releases";

export function Closing({ assets }: { assets: ReleaseAssets }) {
  const { closing, hero } = getMessages();

  return (
    <section className="relative isolate">
      <div className="art-merge absolute inset-x-0 top-36 -bottom-16 -z-10" />
      <Reveal className="frame pt-8 pb-72 lg:pb-80">
        <h2 className="hero-title">{closing.title}</h2>
        <div className="mt-5 flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <p className="lead max-w-[44ch]">{closing.text}</p>
          <DownloadButton assets={assets} labels={hero.download} />
        </div>
      </Reveal>
    </section>
  );
}
