import type { SVGProps } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@gitbud/ui/button";
import { GitHubMark } from "@gitbud/ui/brand-logo";
import { MobileNav } from "@/components/mobile-nav";
import { ThemeToggle } from "@/components/theme-toggle";

interface NavLink {
  label: string;
  href: string;
}

function formatStars(count: number): string {
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(count);
}

function StarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 2.5l2.94 6.32 6.94.76-5.2 4.75 1.46 6.86L12 17.77l-6.14 3.42 1.46-6.86-5.2-4.75 6.94-.76Z" />
    </svg>
  );
}

export function NavShell({
  links,
  githubLabel,
  stars,
}: {
  links: NavLink[];
  githubLabel: string;
  stars: number | null;
}) {
  return (
    <header className="bg-background fixed inset-x-0 top-0 z-50">
      <nav className="frame flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <Image
            src="/gitbud-logo.png"
            alt="GitBud"
            width={24}
            height={24}
            className="dark:invert"
          />
          <span className="text-base font-semibold tracking-tight">GitBud</span>
        </Link>

        <ul className="hidden items-center gap-6 lg:flex">
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className="hover:text-primary text-base font-medium transition-colors"
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <div className="hidden lg:block">
            <ThemeToggle />
          </div>
          <Button variant="secondary" asChild>
            <Link
              href="https://github.com/Daanieeel/gitbud"
              target="_blank"
              rel="noopener noreferrer"
              className="gap-2"
            >
              <GitHubMark className="size-4" />
              {githubLabel}
              {stars !== null && (
                <span className="text-muted-foreground border-foreground/20 flex items-center gap-1 border-l pl-2">
                  <StarIcon className="text-accent-yellow size-3.5" />
                  {formatStars(stars)}
                </span>
              )}
            </Link>
          </Button>
          <div className="lg:hidden">
            <MobileNav links={links} />
          </div>
        </div>
      </nav>
    </header>
  );
}
