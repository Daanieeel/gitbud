import { ColumnsIcon, HourglassIcon, Minimize2Icon, RowsIcon, ZapIcon } from "lucide-react";
import { Checkbox } from "@gitbud/ui/checkbox";
import { NumberInput } from "@gitbud/ui/number-input";
import { SingleSelectField, type SingleSelectOption } from "@/components/pr/SingleSelectField";
import { useSettingsStore } from "@/store/useSettingsStore";
import type { DiffAlgorithm, DiffViewMode } from "@/lib/types";
import { SettingRow, SettingsCard } from "../layout";

const DIFF_VIEW_OPTIONS: SingleSelectOption[] = [
  {
    key: "unified",
    label: "Unified",
    slotLeft: <RowsIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "split",
    label: "Split",
    slotLeft: <ColumnsIcon className="size-3.5 text-muted-foreground" />,
  },
];

const DIFF_ALGORITHM_OPTIONS: SingleSelectOption[] = [
  {
    key: "myers",
    label: "Myers",
    slotLeft: <ZapIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "minimal",
    label: "Minimal",
    slotLeft: <Minimize2Icon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "patience",
    label: "Patience",
    slotLeft: <HourglassIcon className="size-3.5 text-muted-foreground" />,
  },
];

export function DiffPage() {
  const { settings, update } = useSettingsStore();
  return (
    <SettingsCard ids={["diff-view", "ignore-whitespace", "diff-algorithm", "diff-font-size"]}>
      <SettingRow id="diff-view">
        <SingleSelectField
          options={DIFF_VIEW_OPTIONS}
          selected={settings.diff_view}
          onChange={(value) =>
            // SAFETY: `value` is always one of `DIFF_VIEW_OPTIONS`'s own literal keys, and this
            // field has no clear option.
            void update({ diff_view: value as DiffViewMode })
          }
          triggerClassName="h-8 w-32"
          searchable={false}
        />
      </SettingRow>
      <SettingRow id="ignore-whitespace">
        <Checkbox
          aria-label="Ignore whitespace"
          checked={settings.ignore_whitespace}
          onCheckedChange={(checked) => void update({ ignore_whitespace: checked === true })}
        />
      </SettingRow>
      <SettingRow id="diff-algorithm">
        <SingleSelectField
          options={DIFF_ALGORITHM_OPTIONS}
          selected={settings.diff_algorithm}
          onChange={(value) =>
            // SAFETY: `value` is always one of `DIFF_ALGORITHM_OPTIONS`'s own literal keys, and
            // this field has no clear option.
            void update({ diff_algorithm: value as DiffAlgorithm })
          }
          triggerClassName="h-8 w-32"
          searchable={false}
        />
      </SettingRow>
      <SettingRow id="diff-font-size">
        <NumberInput
          value={settings.diff_font_size}
          onChange={(diff_font_size) => void update({ diff_font_size })}
          min={8}
          max={24}
          className="w-28"
        />
      </SettingRow>
    </SettingsCard>
  );
}
