import Image from "next/image";
import { cn } from "@gitbud/ui/utils";

/** Pixel sizes of the files in `public/shots`, each there as `<name>-light` and `<name>-dark`. */
const WINDOW = { width: 2720, height: 1700 };
const SHOTS = {
  changes: WINDOW,
  history: WINDOW,
  pull: WINDOW,
  editor: WINDOW,
  releases: WINDOW,
  files: WINDOW,
  log: WINDOW,
  conflict: WINDOW,
  merge: WINDOW,
  lines: { width: 1120, height: 640 },
  worktrees: { width: 848, height: 644 },
  ignore: { width: 1440, height: 700 },
  blame: { width: 2304, height: 1572 },
  reflog: { width: 1024, height: 832 },
  signing: { width: 1024, height: 1044 },
};

type ShotName = keyof typeof SHOTS;

function isShotName(name: string): name is ShotName {
  return name in SHOTS;
}

interface ProductShotProps {
  name: string;
  alt: string;
  className?: string;
}

/** A screenshot of the app in the page's own theme. The hidden one is never downloaded. */
export function ProductShot({ name, alt, className }: ProductShotProps) {
  if (!isShotName(name)) return null;
  return (
    <>
      {(["light", "dark"] as const).map((theme) => (
        <Image
          key={theme}
          src={`/shots/${name}-${theme}.webp`}
          alt={alt}
          {...SHOTS[name]}
          loading="lazy"
          className={cn(
            "h-auto",
            theme === "light" ? "dark:hidden" : "hidden dark:block",
            className,
          )}
        />
      ))}
    </>
  );
}
