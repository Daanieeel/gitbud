import type { ReactNode } from "react";
import Link from "next/link";
import { AppleMark, LinuxMark, WindowsMark } from "@gitbud/ui/brand-logo";
import { CopyButton } from "@gitbud/ui/copy-button";
import { Button } from "@gitbud/ui/button";
import { Reveal } from "@/components/reveal";
import { getMessages } from "@/i18n/get-messages";
import type { ReleaseAssets, ReleaseFile } from "@/lib/releases";
import { RELEASES_URL } from "@/lib/site";

const FIX_COMMAND = "xattr -cr /Applications/GitBud.app";

export function Downloads({ assets, version }: { assets: ReleaseAssets; version: string | null }) {
  const { download } = getMessages();
  const platforms: {
    name: string;
    icon: typeof AppleMark;
    note: ReactNode;
    files: { label: string; file: ReleaseFile | null }[];
  }[] = [
    {
      name: "macOS",
      icon: AppleMark,
      note: (
        <>
          {download.mac}
          <span className="mt-2 flex items-center gap-2">
            <code className="min-w-0 break-all">{FIX_COMMAND}</code>
            <CopyButton
              value={FIX_COMMAND}
              title="Copy command"
              iconClassName="size-4"
              className="hover:text-foreground shrink-0 p-1"
            />
          </span>
        </>
      ),
      files: [
        { label: "Apple silicon", file: assets.macArm },
        { label: "Intel", file: assets.macIntel },
      ],
    },
    {
      name: "Windows",
      icon: WindowsMark,
      note: download.windows,
      files: [
        { label: "Installer", file: assets.windowsExe },
        { label: "MSI", file: assets.windowsMsi },
      ],
    },
    {
      name: "Linux",
      icon: LinuxMark,
      note: download.linux,
      files: [
        { label: "deb", file: assets.linuxDeb },
        { label: "rpm", file: assets.linuxRpm },
        { label: "AppImage", file: assets.linuxAppImage },
      ],
    },
  ];

  return (
    <section id="download" className="frame scroll-mt-24">
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-12 lg:items-end">
        <h2 className="section-title lg:col-span-7">{download.title}</h2>
        <p className="lead lg:col-span-5">
          {version && `The current version is ${version.replace(/^v/, "")}. `}
          {download.text}
        </p>
      </div>
      <Reveal className="panel mt-10 divide-y divide-[var(--edge)] lg:mt-14">
        {platforms.map(({ name, icon: Icon, note, files }) => {
          const available = files.filter((f) => f.file !== null);
          return (
            <div
              key={name}
              className="grid gap-x-8 gap-y-5 p-6 lg:grid-cols-12 lg:items-center lg:p-8"
            >
              <h3 className="flex items-center gap-3 item-title lg:col-span-3">
                <Icon className="size-5" />
                {name}
              </h3>
              <div className="lead max-w-[56ch] text-[0.9375rem] lg:col-span-5">{note}</div>
              <div className="flex flex-wrap gap-2 lg:col-span-4 lg:justify-end">
                {available.map(({ label, file }) => (
                  <Button
                    key={label}
                    size="lg"
                    variant="secondary"
                    className="w-full px-4 sm:w-auto"
                    asChild
                  >
                    <Link href={file?.href ?? RELEASES_URL}>
                      {label}
                      <span className="text-muted-foreground tabular-nums">
                        {file?.megabytes}&nbsp;MB
                      </span>
                    </Link>
                  </Button>
                ))}
                {available.length === 0 && (
                  <Button size="lg" variant="secondary" className="w-full px-4 sm:w-auto" asChild>
                    <Link href={RELEASES_URL}>{download.missing}</Link>
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </Reveal>
    </section>
  );
}
