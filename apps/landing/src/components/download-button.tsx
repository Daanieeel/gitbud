"use client";

import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { ChevronDown, CircleAlert, Download } from "lucide-react";
import Link from "next/link";
import { Button } from "@gitbud/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@gitbud/ui/popover";
import { cn } from "@gitbud/ui/utils";
import { AppleMark, LinuxMark, WindowsMark } from "@gitbud/ui/brand-logo";
import type { ReleaseAssets, ReleaseFile } from "@/lib/releases";
import { RELEASES_URL } from "@/lib/site";
import { MacSigningFixDialog } from "@/components/mac-signing-fix-dialog";

/** The page's main action is ink on paper, or the other way round: the colour belongs to the
 * artwork. */
const SOLID =
  "bg-foreground text-background hover:bg-foreground/85 h-11 bg-none text-[0.9375rem] shadow-control";

interface DownloadLabels {
  fallback: string;
  mac: string;
  windows: string;
  linux: string;
  moreOptions: string;
}

type DetectedOs = "mac" | "windows" | "linux" | "unknown";

interface DownloadItem {
  label: string;
  href: string;
}

interface DownloadOption {
  label: string;
  file: ReleaseFile | null;
}

export function DownloadButton({
  assets,
  labels,
}: {
  assets: ReleaseAssets;
  labels: DownloadLabels;
}) {
  const [os, setOs] = useState<DetectedOs>("unknown");
  const [mounted, setMounted] = useState(false);
  const [showMacFix, setShowMacFix] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    if (/Mac/.test(ua)) setOs("mac");
    else if (/Win/.test(ua)) setOs("windows");
    else if (/Linux/.test(ua)) setOs("linux");
    setMounted(true);
  }, []);

  const primary = !mounted
    ? { label: labels.fallback, href: RELEASES_URL }
    : os === "mac"
      ? { label: labels.mac, href: (assets.macArm ?? assets.macIntel)?.href ?? RELEASES_URL }
      : os === "windows"
        ? {
            label: labels.windows,
            href: (assets.windowsExe ?? assets.windowsMsi)?.href ?? RELEASES_URL,
          }
        : os === "linux"
          ? {
              label: labels.linux,
              href: (assets.linuxAppImage ?? assets.linuxDeb)?.href ?? RELEASES_URL,
            }
          : { label: labels.fallback, href: RELEASES_URL };

  return (
    <div className="text-foreground flex w-full sm:w-auto">
      <Button
        size="lg"
        className={cn(SOLID, "flex-1 rounded-l-lg rounded-r-none px-5 sm:flex-none")}
        asChild
      >
        <Link
          href={primary.href}
          onClick={() => {
            if (os === "mac") setShowMacFix(true);
          }}
        >
          {primary.label}
        </Link>
      </Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            size="lg"
            className={cn(SOLID, "border-background/20 rounded-l-none rounded-r-lg border-l px-3")}
            aria-label={labels.moreOptions}
          >
            <ChevronDown className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-1">
          {Object.values(assets).every((file) => file === null) ? (
            <div className="flex flex-col items-center gap-2 px-3 py-4 text-center">
              <CircleAlert className="text-muted-foreground size-5" />
              <p className="text-muted-foreground text-xs">Couldn't load release assets.</p>
              <Link
                href={RELEASES_URL}
                className="text-primary text-xs font-medium hover:underline"
              >
                View releases on GitHub
              </Link>
            </div>
          ) : (
            <>
              <DownloadGroup
                label="macOS"
                icon={AppleMark}
                items={[
                  { label: "Apple Silicon", file: assets.macArm },
                  { label: "Intel", file: assets.macIntel },
                ]}
                onItemClick={() => setShowMacFix(true)}
              />
              <DownloadGroup
                label="Windows"
                icon={WindowsMark}
                items={[
                  { label: "Installer (.exe)", file: assets.windowsExe },
                  { label: "MSI", file: assets.windowsMsi },
                ]}
              />
              <DownloadGroup
                label="Linux"
                icon={LinuxMark}
                items={[
                  { label: "AppImage", file: assets.linuxAppImage },
                  { label: ".deb", file: assets.linuxDeb },
                  { label: ".rpm", file: assets.linuxRpm },
                ]}
              />
            </>
          )}
        </PopoverContent>
      </Popover>
      <MacSigningFixDialog open={showMacFix} onOpenChange={setShowMacFix} />
    </div>
  );
}

function DownloadGroup({
  label,
  icon: Icon,
  items,
  onItemClick,
}: {
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  items: DownloadOption[];
  onItemClick?: () => void;
}) {
  const available = items.flatMap<DownloadItem>(({ label: name, file }) =>
    file ? [{ label: name, href: file.href }] : [],
  );
  if (available.length === 0) return null;

  return (
    <div className="py-1">
      <p className="text-muted-foreground flex items-center gap-1.5 px-2 py-1 text-xs font-medium">
        <Icon className="size-3.5" />
        {label}
      </p>
      {available.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          onClick={onItemClick}
          className="hover:bg-accent hover:text-accent-foreground flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors"
        >
          {item.label}
          <Download className="text-muted-foreground size-3.5" />
        </Link>
      ))}
    </div>
  );
}
