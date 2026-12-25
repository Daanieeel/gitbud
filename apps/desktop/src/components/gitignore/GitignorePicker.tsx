import type { ComponentProps } from "react";
import { LogoMultiSelect, type LogoMultiSelectGroup } from "@gitbud/ui/logo-multi-select";
import { GITIGNORE_TEMPLATES, type GitignoreCategory } from "@/lib/gitignore-templates";

const CATEGORY_ORDER: GitignoreCategory[] = [
  "Languages",
  "Frameworks",
  "Editors & IDEs",
  "Operating Systems",
];

const GROUPS: LogoMultiSelectGroup[] = CATEGORY_ORDER.map((category) => ({
  label: category,
  options: GITIGNORE_TEMPLATES.filter((t) => t.category === category)
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((t) => ({ value: t.id, label: t.label, icon: t.icon })),
}));

type GitignorePickerProps = Pick<
  ComponentProps<typeof LogoMultiSelect>,
  "selected" | "onChange" | "className" | "placeholder" | "confirm"
>;

/** Thin wrapper pre-wiring the generic LogoMultiSelect primitive to the gitignore template
 * catalog. Shared by the create-repo dialog and the .gitignore tab. */
export function GitignorePicker({
  placeholder = ".gitignore templates",
  ...props
}: GitignorePickerProps) {
  return (
    <LogoMultiSelect
      groups={GROUPS}
      placeholder={placeholder}
      searchPlaceholder="Search templates…"
      {...props}
    />
  );
}
