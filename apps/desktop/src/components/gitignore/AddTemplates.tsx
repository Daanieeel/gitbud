import { useState } from "react";
import { buildGitignore } from "@/lib/gitignore-templates";
import { GitignorePicker } from "./GitignorePicker";

interface AddTemplatesProps {
  busy: boolean;
  onAdd: (block: string) => void;
}

export function AddTemplates({ busy, onAdd }: AddTemplatesProps) {
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <GitignorePicker
      selected={selected}
      onChange={setSelected}
      placeholder="Templates"
      confirm={{
        label: "Add to .gitignore",
        disabled: busy,
        onClick: () => {
          onAdd(buildGitignore(selected));
          setSelected([]);
        },
      }}
    />
  );
}
