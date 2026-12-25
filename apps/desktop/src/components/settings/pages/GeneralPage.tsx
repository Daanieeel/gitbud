import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { Checkbox } from "@gitbud/ui/checkbox";
import { SingleSelectField, type SingleSelectOption } from "@/components/pr/SingleSelectField";
import { useSettingsStore } from "@/store/useSettingsStore";
import type { DateFormatMode, ThemeMode, TimeFormatMode } from "@/lib/types";
import { SettingRow, SettingsCard } from "../layout";
import { UpdateChecker } from "../UpdateChecker";
import { DATE_FORMAT_OPTIONS, TIME_FORMAT_OPTIONS, TIMEZONE_OPTIONS } from "./regionOptions";

const THEME_OPTIONS: SingleSelectOption[] = [
  {
    key: "light",
    label: "Light",
    slotLeft: <SunIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "dark",
    label: "Dark",
    slotLeft: <MoonIcon className="size-3.5 text-muted-foreground" />,
  },
  {
    key: "system",
    label: "System",
    slotLeft: <MonitorIcon className="size-3.5 text-muted-foreground" />,
  },
];

export function GeneralPage() {
  const { settings, update } = useSettingsStore();
  return (
    <>
      <SettingsCard title="Appearance" ids={["theme"]}>
        <SettingRow id="theme">
          <SingleSelectField
            options={THEME_OPTIONS}
            selected={settings.theme}
            onChange={(value) =>
              // SAFETY: `value` is always one of `THEME_OPTIONS`'s own literal keys, and this
              // field has no clear option.
              void update({ theme: value as ThemeMode })
            }
            triggerClassName="h-8 w-32"
            searchable={false}
          />
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="Region" ids={["timezone", "date-format", "time-format"]}>
        <SettingRow id="timezone">
          <SingleSelectField
            options={TIMEZONE_OPTIONS}
            selected={settings.timezone}
            onChange={(timezone) => void update({ timezone })}
            triggerClassName="h-8 w-56"
          />
        </SettingRow>
        <SettingRow id="date-format">
          <SingleSelectField
            options={DATE_FORMAT_OPTIONS}
            selected={settings.date_format}
            onChange={(value) =>
              // SAFETY: `value` is always one of `DATE_FORMAT_OPTIONS`'s own literal keys, and
              // this field has no clear option.
              void update({ date_format: value as DateFormatMode })
            }
            triggerClassName="h-8 w-64"
            searchable={false}
          />
        </SettingRow>
        <SettingRow id="time-format">
          <SingleSelectField
            options={TIME_FORMAT_OPTIONS}
            selected={settings.time_format}
            onChange={(value) =>
              // SAFETY: `value` is always one of `TIME_FORMAT_OPTIONS`'s own literal keys, and
              // this field has no clear option.
              void update({ time_format: value as TimeFormatMode })
            }
            triggerClassName="h-8 w-64"
            searchable={false}
          />
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="App" ids={["notifications", "updates"]}>
        <SettingRow id="notifications">
          <Checkbox
            aria-label="Desktop notifications"
            checked={settings.desktop_notifications}
            onCheckedChange={(checked) => void update({ desktop_notifications: checked === true })}
          />
        </SettingRow>
        <SettingRow id="updates" below={<UpdateChecker />} />
      </SettingsCard>
    </>
  );
}
