import Image from "next/image";
import Link from "next/link";
import { NetlifyBadge } from "@/components/netlify-badge";
import { getMessages } from "@/i18n/get-messages";
import { DISCORD_DM_URL } from "@/lib/site";

export function Footer() {
  const { footer } = getMessages();

  return (
    <footer className="border-t border-[var(--edge)]">
      <div className="frame grid gap-10 py-12 text-sm lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-6">
          <p className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
            <Image src="/gitbud-logo.png" alt="" width={22} height={22} className="dark:invert" />
            GitBud
          </p>
          <p className="text-muted-foreground mt-3 max-w-[46ch] text-pretty">
            {footer.about} {footer.sponsor}{" "}
            <Link href={DISCORD_DM_URL} className="text-foreground underline underline-offset-4">
              {footer.sponsorCta}
            </Link>
          </p>
        </div>
        <ul className="flex flex-wrap gap-x-6 gap-y-3 lg:col-span-4">
          {footer.links.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="text-link">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="lg:col-span-2 lg:justify-self-end">
          <NetlifyBadge />
        </div>
      </div>
    </footer>
  );
}
