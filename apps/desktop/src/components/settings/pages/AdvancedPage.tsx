import { useState } from "react";
import { DownloadIcon, UploadIcon } from "lucide-react";
import { save, open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { Button } from "@gitbud/ui/button";
import { Checkbox } from "@gitbud/ui/checkbox";
import { Input } from "@gitbud/ui/input";
import { isSinglePath } from "@/lib/dialogPaths";
import { useSettingsStore } from "@/store/useSettingsStore";
import { ConfirmPopover } from "../ConfirmPopover";
import { SettingRow, SettingsCard } from "../layout";

export function AdvancedPage() {
  const { settings, update, exportTo, importFrom } = useSettingsStore();
  const [backupError, setBackupError] = useState<string | null>(null);

  const exportSettings = async () => {
    setBackupError(null);
    try {
      const dest = await save({
        title: "Export GitBud Settings",
        defaultPath: "gitbud-settings.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (dest) await exportTo(dest);
    } catch (e) {
      setBackupError(String(e));
    }
  };

  const importSettings = async () => {
    setBackupError(null);
    try {
      const src = await openFileDialog({
        title: "Import GitBud Settings",
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (isSinglePath(src)) await importFrom(src);
    } catch (e) {
      setBackupError(String(e));
    }
  };

  return (
    <>
      <SettingsCard title="Git" ids={["git-binary", "fs-watch"]}>
        <SettingRow id="git-binary">
          <Input
            aria-label="Git binary path"
            className="h-8 w-56"
            placeholder="git"
            value={settings.git_binary_path ?? ""}
            onChange={(e) => void update({ git_binary_path: e.target.value || null })}
          />
        </SettingRow>
        <SettingRow id="fs-watch">
          <Checkbox
            aria-label="Filesystem watch"
            checked={settings.fs_watch_enabled}
            onCheckedChange={(checked) => void update({ fs_watch_enabled: checked === true })}
          />
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="Backup" ids={["backup"]}>
        <SettingRow
          id="backup"
          below={backupError && <p className="text-xs text-destructive">{backupError}</p>}
        >
          <Button size="sm" variant="secondary" onClick={() => void exportSettings()}>
            <DownloadIcon className="size-3.5" />
            Export…
          </Button>
          <ConfirmPopover
            text="Importing replaces all your current settings."
            confirmLabel="Choose file"
            onConfirm={() => void importSettings()}
          >
            <Button size="sm" variant="secondary">
              <UploadIcon className="size-3.5" />
              Import…
            </Button>
          </ConfirmPopover>
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="Experimental" tone="danger" ids={["provider-gating"]}>
        <SettingRow id="provider-gating">
          <Checkbox
            aria-label="Disable provider gating"
            variant="destructive"
            checked={settings.disable_provider_gating}
            onCheckedChange={(checked) =>
              void update({ disable_provider_gating: checked === true })
            }
          />
        </SettingRow>
      </SettingsCard>
    </>
  );
}
