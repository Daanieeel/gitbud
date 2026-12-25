import Link from "next/link";
import { getMessages } from "@/i18n/get-messages";
import { DownloadButton } from "@/components/download-button";
import { HeadlineConflict } from "@/components/headline-conflict";
import type { ReleaseAssets } from "@/lib/releases";
import { GITHUB_URL } from "@/lib/site";

export function Hero({ assets }: { assets: ReleaseAssets }) {
  const { hero } = getMessages();

  return (
    <section className="frame pt-28 sm:pt-32">
      <HeadlineConflict
        mine={hero.mine}
        theirs={hero.theirs}
        invite={hero.invite}
        saved={hero.saved}
      >
        <div className="mt-6 flex flex-col gap-6 lg:mt-8 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
          <p className="max-w-[52ch] text-lg text-pretty">{hero.description}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-4">
            <DownloadButton assets={assets} labels={hero.download} />
            <Link href={GITHUB_URL} className="text-link">
              {hero.secondaryCta}
            </Link>
          </div>
        </div>
      </HeadlineConflict>
    </section>
  );
}
