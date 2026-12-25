import type { EditorCliStatus } from "@/lib/types";

export interface EditorErrorToast {
  message: string;
  /** Label of the button that installs the missing CLI, `null` when installing can't help. */
  installLabel: string | null;
}

/** What to tell the user when launching an editor failed. */
export function editorErrorToast(
  error: string,
  status: EditorCliStatus | null | undefined,
): EditorErrorToast {
  if (status?.state === "missing") {
    return { message: error, installLabel: `Install '${status.command}' CLI` };
  }
  if (status?.state === "app-missing") {
    return {
      message: `${status.editor_name} doesn't seem to be installed. Install it, or pick another editor in Settings.`,
      installLabel: null,
    };
  }
  return { message: error, installLabel: null };
}
