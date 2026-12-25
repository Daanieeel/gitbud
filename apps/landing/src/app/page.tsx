import { Closing } from "@/components/closing";
import { Downloads } from "@/components/downloads";
import { Faq } from "@/components/faq";
import { FeatureCells } from "@/components/feature-cells";
import { FeatureIndex } from "@/components/feature-index";
import { Hero } from "@/components/hero";
import { PrStory } from "@/components/pr-story";
import { ReleaseGraph } from "@/components/release-graph";
import { Reveal } from "@/components/reveal";
import { Showcase } from "@/components/showcase";
import { Weight } from "@/components/weight";
import { getMessages } from "@/i18n/get-messages";
import { getSoftwareApplicationJsonLd } from "@/lib/json-ld";
import { getLatestRelease } from "@/lib/releases";

export default async function HomePage() {
  const { meta } = getMessages();
  const jsonLd = getSoftwareApplicationJsonLd(meta.description);
  const { version, assets } = await getLatestRelease();

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <Hero assets={assets} />
      <div className="mt-24 flex flex-col gap-24 lg:mt-36 lg:gap-40">
        <section id="features" className="frame scroll-mt-24">
          <Reveal>
            <Showcase />
          </Reveal>
        </section>
        <Weight assets={assets} />
        <PrStory />
        <FeatureCells />
        <section id="new" className="scroll-mt-16 border-y border-[var(--edge)]">
          <Reveal className="frame py-20 lg:py-28">
            <ReleaseGraph />
          </Reveal>
        </section>
        <section className="frame">
          <Reveal>
            <FeatureIndex />
          </Reveal>
        </section>
        <Downloads assets={assets} version={version} />
        <Faq />
        <Closing assets={assets} />
      </div>
    </main>
  );
}
