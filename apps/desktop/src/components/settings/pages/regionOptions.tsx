import { GlobeIcon } from "lucide-react";
import Flag from "react-flagpack";
import "react-flagpack/dist/style.css";
import { listTimezones, systemTimezone } from "@/lib/timezone";
import { countryForTimezone, countryNameForTimezone, flagAssetCode } from "@/lib/timezoneCountries";
import type { SingleSelectOption } from "@/components/pr/SingleSelectField";

// Computed once at module load, not per render: neither the runtime's full zone list nor the
// machine's own resolved zone changes while the app is running.
const TIMEZONES = listTimezones();
const SYSTEM_TIMEZONE = systemTimezone();

function timezoneFlag(tz: string) {
  const code = countryForTimezone(tz);
  // Falls back to a generic globe rather than leaving `slotLeft` empty: a zone missing from
  // `TIMEZONE_COUNTRY` (a newer IANA addition, most likely) would otherwise be the only option
  // in the list with nothing in that slot, reading as broken rather than "no flag for this one".
  return code ? (
    <Flag code={flagAssetCode(code)} size="s" hasBorder={false} />
  ) : (
    <GlobeIcon className="size-3.5 text-muted-foreground" />
  );
}

function timezoneOption(tz: string): SingleSelectOption {
  // The IANA name itself (`_` standing in for a space, e.g. "New_York") is what's stored and
  // looked up everywhere else: only the display label/search text render it human-readable.
  const displayName = tz.replace(/_/g, " ");
  return {
    key: tz,
    label: displayName,
    // Includes the country's display name (not just the zone's own city name) so typing e.g.
    // "Germany" finds "Europe/Berlin" too, not only "berlin" itself.
    searchText: `${displayName} ${countryNameForTimezone(tz) ?? ""}`,
    slotLeft: timezoneFlag(tz),
  };
}

// The handful of zones shown above the divider, ahead of the full A-Z list, major business/
// population hubs across time zones, not derived from anything about the current user. Each
// entry lists every alternate spelling `Intl.supportedValuesOf` might return for it (engines
// disagree, e.g. "Asia/Kolkata" vs the older "Asia/Calcutta") so this still resolves correctly
// regardless of which one this runtime actually reports.
const COMMON_TIMEZONE_CANDIDATES: string[][] = [
  ["America/New_York"],
  ["America/Chicago"],
  ["America/Denver"],
  ["America/Los_Angeles"],
  ["Europe/London"],
  ["Europe/Paris"],
  ["Asia/Kolkata", "Asia/Calcutta"],
  ["Asia/Shanghai"],
  ["Asia/Tokyo"],
  ["Australia/Sydney"],
];
const TIMEZONE_SET = new Set(TIMEZONES);
const COMMON_TIMEZONES = COMMON_TIMEZONE_CANDIDATES.map((candidates) =>
  candidates.find((tz) => TIMEZONE_SET.has(tz)),
).filter((tz) => tz !== undefined);
const COMMON_TIMEZONE_SET = new Set(COMMON_TIMEZONES);
const REST_TIMEZONES = TIMEZONES.filter((tz) => !COMMON_TIMEZONE_SET.has(tz));

export const TIMEZONE_OPTIONS: SingleSelectOption[] = [
  {
    key: "system",
    label: `System (${SYSTEM_TIMEZONE.replace(/_/g, " ")})`,
    searchText: `system ${SYSTEM_TIMEZONE.replace(/_/g, " ")} ${countryNameForTimezone(SYSTEM_TIMEZONE) ?? ""}`,
    slotLeft: timezoneFlag(SYSTEM_TIMEZONE),
  },
  ...COMMON_TIMEZONES.map(timezoneOption),
  ...REST_TIMEZONES.map((tz, i) => ({ ...timezoneOption(tz), separatorBefore: i === 0 })),
];

// "European"/"American" are representative, not literal, the flag names the numeric convention
// (24-hour, dd.MM.yyyy) each stands for, not a claim that only that one country uses it.
const TIMEZONE_FORMAT_ICON = <GlobeIcon className="size-3.5 text-muted-foreground" />;

export const DATE_FORMAT_OPTIONS: SingleSelectOption[] = [
  {
    key: "american",
    label: "American (MM/dd/yyyy)",
    slotLeft: <Flag code={flagAssetCode("US")} size="s" hasBorder={false} />,
  },
  {
    key: "european",
    label: "European (dd.MM.yyyy)",
    slotLeft: <Flag code="EU" size="s" hasBorder={false} />,
  },
  {
    key: "timezone",
    label: "According to time zone",
    slotLeft: TIMEZONE_FORMAT_ICON,
  },
];

export const TIME_FORMAT_OPTIONS: SingleSelectOption[] = [
  {
    key: "american",
    label: "American (12-hour)",
    slotLeft: <Flag code={flagAssetCode("US")} size="s" hasBorder={false} />,
  },
  {
    key: "european",
    label: "European (24-hour)",
    slotLeft: <Flag code="EU" size="s" hasBorder={false} />,
  },
  {
    key: "timezone",
    label: "According to time zone",
    slotLeft: TIMEZONE_FORMAT_ICON,
  },
];
