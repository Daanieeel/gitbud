import { ArrowDownAZIcon, FolderTreeIcon, GripVerticalIcon, HistoryIcon } from "lucide-react";
import { Checkbox } from "@gitbud/ui/checkbox";
import { SingleSelectField, type SingleSelectOption } from "@/components/pr/SingleSelectField";
import { useSettingsStore } from "@/store/useSettingsStore";
import type { SidebarSort } from "@/lib/types";
import { SettingRow, SettingsCard } from "../layout";

const SIDEBAR_SORT_OPTIONS: SingleSelectOption[] = [
  {
    key: "group",
    label: "Grouped by owner",
    slotLeft: <FolderTreeIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "name",
    label: "Name",
    slotLeft: <ArrowDownAZIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "recent",
    label: "Recently used",
    slotLeft: <HistoryIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "manual",
    label: "Manual order",
    slotLeft: <GripVerticalIcon className="size-3.5 text-muted-foreground" />,
  },
];

export function SidebarPage() {
  const { settings, update } = useSettingsStore();
  return (
    <SettingsCard ids={["ahead-behind", "sidebar-sort"]}>
      <SettingRow id="ahead-behind">
        <Checkbox
          aria-label="Show ahead/behind badges"
          checked={settings.show_ahead_behind}
          onCheckedChange={(checked) => void update({ show_ahead_behind: checked === true })}
        />
      </SettingRow>
      <SettingRow id="sidebar-sort">
        <SingleSelectField
          options={SIDEBAR_SORT_OPTIONS}
          selected={settings.sidebar_sort}
          onChange={(value) =>
            // SAFETY: `value` is always one of `SIDEBAR_SORT_OPTIONS`'s own literal keys, and
            // this field has no clear option.
            void update({ sidebar_sort: value as SidebarSort })
          }
          triggerClassName="h-8 w-44"
          searchable={false}
        />
      </SettingRow>
    </SettingsCard>
  );
}
