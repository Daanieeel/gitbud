/** Where a clone of the repo at `oldPath` lands inside `parent`: a folder of the same name. */
export function cloneDestination(parent: string, oldPath: string): string {
  const separator = parent.includes("\\") ? "\\" : "/";
  const name = oldPath.split(/[/\\]/).filter(Boolean).pop() ?? "repository";
  return `${parent.replace(/[/\\]+$/, "")}${separator}${name}`;
}
