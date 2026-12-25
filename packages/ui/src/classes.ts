import { cva } from "class-variance-authority";

/// The classes of the primitives, the one place they are written. Ported from Nookly's design
/// system: change a look here rather than at a call site.

export const INPUT_CLASSES =
  "flex h-8 w-full min-w-0 rounded-md border border-input bg-raised px-3 py-1 text-ui shadow-control transition-colors outline-none placeholder:text-muted-foreground hover:bg-accent/50 focus-ring aria-invalid:border-destructive aria-invalid:[--ring:var(--destructive)] disabled:cursor-not-allowed disabled:opacity-50";

export const TEXTAREA_CLASSES =
  "flex w-full min-w-0 resize-none rounded-md border border-input bg-raised px-3 py-2 text-ui shadow-control transition-colors outline-none placeholder:text-muted-foreground hover:bg-accent/50 focus-ring aria-invalid:border-destructive aria-invalid:[--ring:var(--destructive)] disabled:cursor-not-allowed disabled:opacity-50";

export const SKELETON_CLASSES = "animate-pulse rounded-md bg-foreground/10";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-ui font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 outline-none focus-ring",
  {
    variants: {
      variant: {
        default:
          "bg-primary bg-linear-to-b from-white/15 to-white/0 text-primary-foreground shadow-primary hover:from-white/25",
        destructive:
          "[--solid:var(--color-solid-destructive)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid hover:from-white/25 [&_svg]:text-white [&_.text-caution]:text-white [&_.text-destructive]:text-white [&_.text-positive]:text-white",
        warning:
          "[--solid:var(--color-solid-warning)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid hover:from-white/25 [&_svg]:text-white [&_.text-caution]:text-white [&_.text-destructive]:text-white [&_.text-positive]:text-white",
        caution:
          "[--solid:var(--color-solid-caution)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid hover:from-white/25 [&_svg]:text-white [&_.text-caution]:text-white [&_.text-destructive]:text-white [&_.text-positive]:text-white",
        outline: "border border-input bg-transparent hover:bg-accent hover:text-accent-foreground",
        positive:
          "[--solid:var(--color-solid-positive)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid hover:from-white/25 [&_svg]:text-white [&_.text-caution]:text-white [&_.text-destructive]:text-white [&_.text-positive]:text-white",
        neutral:
          "bg-muted-foreground/20 border border-muted-foreground text-white hover:bg-muted-foreground/40",
        secondary:
          "border border-input bg-raised shadow-control hover:bg-accent hover:text-accent-foreground",
        ghost: "hover:bg-foreground/6 hover:text-accent-foreground",
        muted: "text-muted-foreground/60 hover:bg-foreground/6 hover:text-muted-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        linkMuted: "text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
        destructiveGhost: "text-destructive hover:bg-destructive/10",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-10 px-8",
        icon: "size-9",
        iconSm: "size-7",
        // A row in a popover's list: its corners follow the popover's, one border and padding in.
        row: "rounded-sm px-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

const BADGE_BASE =
  "inline-flex items-center rounded-sm border font-medium leading-none whitespace-nowrap";

const BADGE_SIZES = {
  sm: "px-1 py-0.5 text-[11px]",
  md: "px-1.5 py-0.5 text-xs",
  lg: "px-2.5 py-1 text-sm",
} as const;

/// The badge draws the buttons' own looks: a glossy main
/// colour and solid status colours with a white label.
export const badgeVariants = cva(BADGE_BASE, {
  variants: {
    variant: {
      default:
        "border-transparent bg-primary bg-linear-to-b from-white/15 to-white/0 text-primary-foreground shadow-primary",
      primary:
        "border-transparent bg-primary bg-linear-to-b from-white/15 to-white/0 text-primary-foreground shadow-primary",
      secondary: "border-input bg-raised text-foreground shadow-control",
      outline: "border-foreground/30 text-foreground",
      ghost: "border-transparent bg-transparent text-foreground",
      neutral: "border-foreground/15 bg-foreground/10 text-foreground",
      positive:
        "border-transparent [--solid:var(--color-solid-positive)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid",
      caution:
        "border-transparent [--solid:var(--color-solid-caution)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid",
      warning:
        "border-transparent [--solid:var(--color-solid-warning)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid",
      destructive:
        "border-transparent [--solid:var(--color-solid-destructive)] text-white bg-(--solid) bg-linear-to-b from-white/15 to-white/0 shadow-solid",
    },
    size: BADGE_SIZES,
  },
  defaultVariants: {
    variant: "secondary",
    size: "sm",
  },
});
