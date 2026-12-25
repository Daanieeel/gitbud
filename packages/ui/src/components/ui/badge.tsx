import * as React from "react";
import type { VariantProps } from "class-variance-authority";

import { badgeVariants } from "../../classes";
import { cn } from "../../lib/utils";

function Badge({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
