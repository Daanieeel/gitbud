import { toast } from "sonner";
import { editorErrorToast } from "@/lib/editorCli";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { api } from "@/lib/tauri";
import { useSettingsStore } from "@/store/useSettingsStore";

/** Links an editor's command-line launcher, reporting progress and outcome in a toast. */
export async function installEditorCli(editorId: string): Promise<void> {
  const id = toast.loading("Installing editor CLI…");
  try {
    const path = await api.installEditorCli(editorId);
    toast.success(`Editor CLI installed at ${path}`, { id });
  } catch (error) {
    toast.error(String(error), { id });
  } finally {
    await queryClient.invalidateQueries({ queryKey: queryKeys.editorCli(editorId) });
  }
}

/** Opens `path` in the favorite editor. Every "Open in editor" action goes through here, so they
 * all fail the same way, with the CLI install offered where it would help. */
export async function openInEditor(path: string): Promise<void> {
  const { favorite_editor: editorId, custom_editor_command: customCommand } =
    useSettingsStore.getState().settings;
  if (!editorId) return;
  try {
    await api.openInEditor(path, editorId, customCommand);
  } catch (error) {
    const status = await api.getEditorCliStatus(editorId).catch(() => null);
    const { message, installLabel } = editorErrorToast(String(error), status);
    toast.error(message, {
      // Long enough to reach for the button.
      duration: installLabel ? 15000 : undefined,
      action: installLabel
        ? { label: installLabel, onClick: () => void installEditorCli(editorId) }
        : undefined,
    });
  }
}
