import Link from "next/link";
import { getMessages } from "@/i18n/get-messages";
import { Button } from "@gitbud/ui/button";
import { GitHubMark } from "@gitbud/ui/brand-logo";
import { DownloadButton } from "@/components/download-button";
import { HeadlineConflict } from "@/components/headline-conflict";
import type { ReleaseAssets } from "@/lib/releases";
import { GITHUB_URL } from "@/lib/site";

export function Hero({ assets }: { assets: ReleaseAssets }) {
  const { hero } = getMessages();

  return (
    <section className="relative isolate">
      <div className="art-branches absolute inset-x-0 top-0 -z-10 h-[62rem] max-h-full" />
      <div className="frame pt-32 sm:pt-44">
        <HeadlineConflict
          mine={hero.mine}
          theirs={hero.theirs}
          invite={hero.invite}
          saved={hero.saved}
        >
          <div className="mt-6 flex flex-col gap-6 lg:mt-8 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
            <p className="lead max-w-[50ch]">{hero.description}</p>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <DownloadButton assets={assets} labels={hero.download} />
              <Button
                size="lg"
                variant="secondary"
                className="h-11 w-full rounded-lg px-5 text-[0.9375rem] sm:w-auto"
                asChild
              >
                <Link href={GITHUB_URL}>
                  <GitHubMark className="size-4" />
                  {hero.secondaryCta}
                </Link>
              </Button>
            </div>
          </div>
        </HeadlineConflict>
      </div>
    </section>
  );
}
