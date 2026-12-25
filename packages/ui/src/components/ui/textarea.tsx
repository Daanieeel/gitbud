import * as React from "react";

import { TEXTAREA_CLASSES } from "../../classes";
import { cn } from "../../lib/utils";

function Textarea({ className, autoComplete = "off", ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      autoComplete={autoComplete}
      data-slot="textarea"
      className={cn(TEXTAREA_CLASSES, className)}
      {...props}
    />
  );
}

export { Textarea };
