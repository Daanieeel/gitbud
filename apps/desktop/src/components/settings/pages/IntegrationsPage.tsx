import { ChevronDownIcon, CodeIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { CardPicker } from "@gitbud/ui/card-picker";
import { useCustomEditorIcon } from "@/hooks/queries/useCustomEditorIcon";
import { CUSTOM_EDITOR_ID, customEditorName, findEditor } from "@/lib/editors";
import { useSettingsStore } from "@/store/useSettingsStore";
import type { OpenPrAfterCreation } from "@/lib/types";
import { EditorCliStatus } from "../EditorCliStatus";
import { EditorPicker } from "../EditorPicker";
import { SettingRow, SettingsCard } from "../layout";

const OPEN_PR_OPTIONS: { value: OpenPrAfterCreation; label: string; description: string }[] = [
  { value: "in-app", label: "In-App", description: "Open it in the Pull Requests tab" },
  { value: "provider", label: "Provider", description: "Open it in your browser" },
];

export function IntegrationsPage() {
  const { settings, update } = useSettingsStore();
  const favoriteEditor = findEditor(settings.favorite_editor);
  const customCommand =
    settings.favorite_editor === CUSTOM_EDITOR_ID ? settings.custom_editor_command : null;
  const customIcon = useCustomEditorIcon(customCommand);

  return (
    <>
      <SettingsCard title="Editor" ids={["editor"]}>
        <SettingRow
          id="editor"
          below={
            settings.favorite_editor && <EditorCliStatus editorId={settings.favorite_editor} />
          }
        >
          <EditorPicker
            onSelect={(favorite_editor, customAppPath) =>
              void update({
                favorite_editor,
                custom_editor_command:
                  favorite_editor === CUSTOM_EDITOR_ID ? (customAppPath ?? null) : null,
              })
            }
          >
            <Button variant="secondary" size="sm" className="w-56 justify-start">
              {favoriteEditor && (
                <>
                  <img src={favoriteEditor.icon} alt="" className="size-4 shrink-0" />
                  <span className="truncate">{favoriteEditor.name}</span>
                </>
              )}
              {!favoriteEditor && customCommand && (
                <>
                  {customIcon ? (
                    <img src={customIcon} alt="" className="size-4 shrink-0" />
                  ) : (
                    <CodeIcon className="size-4 shrink-0" />
                  )}
                  <span className="truncate" title={customCommand}>
                    {customEditorName(customCommand)}
                  </span>
                </>
              )}
              {!favoriteEditor && !customCommand && (
                <span className="text-muted-foreground">Choose an editor…</span>
              )}
              <ChevronDownIcon className="ml-auto size-3.5 opacity-50" />
            </Button>
          </EditorPicker>
        </SettingRow>
      </SettingsCard>
      <SettingsCard title="Pull requests" ids={["open-pr"]}>
        <SettingRow
          id="open-pr"
          below={
            <CardPicker
              value={settings.open_pr_after_creation}
              onChange={(open_pr_after_creation) => void update({ open_pr_after_creation })}
              options={OPEN_PR_OPTIONS}
            />
          }
        />
      </SettingsCard>
    </>
  );
}
