import { useEffect, useState } from "react";
import { FolderOpenIcon, Trash2Icon } from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { Button } from "@gitbud/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@gitbud/ui/dialog";
import { Slider } from "@gitbud/ui/slider";
import { api } from "@/lib/tauri";
import type { CacheLevel } from "@/lib/types";
import { useSettingsStore } from "@/store/useSettingsStore";
import { ConfirmPopover } from "../ConfirmPopover";
import { SettingRow, SettingsCard } from "../layout";

const CACHE_LEVELS: { key: CacheLevel; label: string; tooltip: string }[] = [
  { key: "none", label: "None", tooltip: "Freed instantly. Lowest memory, most refetching." },
  { key: "minimal", label: "Minimal", tooltip: "Freed after 5 seconds." },
  { key: "balanced", label: "Balanced", tooltip: "Freed after 30 seconds. Default." },
  { key: "relaxed", label: "Relaxed", tooltip: "Freed after 2 minutes. Snappiest, most memory." },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

type CacheKind = "repo" | "avatar";

const CLEAR = {
  repo: () => api.clearRepoCache(),
  avatar: () => api.clearAvatarCache(),
} satisfies Record<CacheKind, () => Promise<void>>;

async function loadSizes(): Promise<Record<CacheKind, number>> {
  const { repoBytes, avatarBytes } = await api.getCacheSizes();
  return { repo: repoBytes, avatar: avatarBytes };
}

export function StoragePage() {
  const { settings, update } = useSettingsStore();
  const [pendingCacheLevel, setPendingCacheLevel] = useState<CacheLevel | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [sizes, setSizes] = useState<Record<CacheKind, number> | null>(null);
  const [clearing, setClearing] = useState<CacheKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadSizes().then(setSizes);
  }, []);

  const clear = async (kind: CacheKind) => {
    setClearing(kind);
    setError(null);
    try {
      await CLEAR[kind]();
      setSizes(await loadSizes());
    } catch (e) {
      setError(String(e));
    } finally {
      setClearing(null);
    }
  };

  const clearControl = (kind: CacheKind, confirmText: string) => (
    <>
      <span className="text-xs text-muted-foreground tabular-nums">
        {sizes === null ? "…" : formatBytes(sizes[kind])}
      </span>
      <ConfirmPopover text={confirmText} confirmLabel="Clear" onConfirm={() => void clear(kind)}>
        <Button
          variant="destructiveGhost"
          size="sm"
          disabled={clearing !== null || sizes?.[kind] === 0}
        >
          <Trash2Icon className="size-3.5" />
          {clearing === kind ? "Clearing…" : "Clear"}
        </Button>
      </ConfirmPopover>
    </>
  );

  return (
    <>
      <SettingsCard title="Memory" ids={["memory-usage"]}>
        <SettingRow
          id="memory-usage"
          below={
            <Slider
              aria-label="Memory usage"
              min={0}
              max={CACHE_LEVELS.length - 1}
              step={1}
              value={[CACHE_LEVELS.findIndex((l) => l.key === settings.cache_level)]}
              onValueChange={([index]) => setPendingCacheLevel(CACHE_LEVELS[index].key)}
              marks={CACHE_LEVELS.map((l, i) => ({
                value: i,
                label: l.label,
                tooltip: l.tooltip,
              }))}
            />
          }
        />
      </SettingsCard>
      <SettingsCard title="On disk" ids={["local-data"]}>
        <SettingRow id="local-data">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void api.getCacheDirPath().then((dir) => revealItemInDir(dir))}
          >
            <FolderOpenIcon className="size-3.5" />
            Open folder
          </Button>
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="Clear data" tone="danger" ids={["repo-cache", "avatar-cache"]}>
        <SettingRow id="repo-cache">
          {clearControl(
            "repo",
            "Delete all cached PR data? It'll be fetched again from GitHub as needed.",
          )}
        </SettingRow>
        <SettingRow id="avatar-cache">
          {clearControl("avatar", "Delete all cached avatars? They'll be fetched again as needed.")}
        </SettingRow>
      </SettingsCard>
      {error && <p className="text-xs text-destructive">{error}</p>}

      <Dialog
        open={pendingCacheLevel !== null}
        onOpenChange={(open) => !open && setPendingCacheLevel(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Restart required</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Changing memory usage takes effect on the next launch. Restart now to apply it, or
            cancel to keep the current setting.
          </p>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={restarting}
              onClick={() => setPendingCacheLevel(null)}
            >
              Cancel
            </Button>
            <Button
              disabled={restarting}
              onClick={() => {
                if (!pendingCacheLevel) return;
                setRestarting(true);
                void update({ cache_level: pendingCacheLevel }).then(() => relaunch());
              }}
            >
              {restarting ? "Restarting…" : "Restart now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
