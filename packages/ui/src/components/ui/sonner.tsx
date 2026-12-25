import type * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster({ theme = "system", ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={
        // SAFETY: these are CSS custom properties (not standard style props), which
        // `React.CSSProperties` doesn't model; consumed via `var(...)` in styles.css.
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-xl)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          title: "whitespace-pre-line",
          // Only the icon carries the kind's color; the toast itself stays a neutral popover.
          success: "[&_[data-icon]]:text-positive",
          error: "[&_[data-icon]]:text-destructive",
          warning: "[&_[data-icon]]:text-warning",
          info: "[&_[data-icon]]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
