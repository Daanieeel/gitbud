import { SKELETON_CLASSES } from "../../classes";
import { cn } from "../../lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn(SKELETON_CLASSES, className)} {...props} />;
}

export { Skeleton };
