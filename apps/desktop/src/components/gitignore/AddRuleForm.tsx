import { useState, type FormEvent } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { CheckboxGroup } from "@gitbud/ui/checkbox-group";
import { Input } from "@gitbud/ui/input";
import { isValidPattern, type RuleInput } from "@/lib/gitignoreDoc";
import { buildGitignore } from "@/lib/gitignore-templates";
import { GitignorePicker } from "./GitignorePicker";

interface AddRuleFormProps {
  busy: boolean;
  onAdd: (rule: RuleInput, comment: string) => void;
  onAddTemplates: (block: string) => void;
}

export function AddRuleForm({ busy, onAdd, onAddTemplates }: AddRuleFormProps) {
  const [pattern, setPattern] = useState("");
  const [comment, setComment] = useState("");
  const [negated, setNegated] = useState(false);
  const [templates, setTemplates] = useState<string[]>([]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !isValidPattern(pattern)) return;
    onAdd({ pattern, negated }, comment);
    setPattern("");
    setComment("");
    setNegated(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Pattern"
          placeholder="Pattern, e.g. *.log or build/"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          className="w-64 font-mono"
        />
        <Input
          aria-label="Comment"
          placeholder="Comment (optional)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="w-56"
        />
        <CheckboxGroup
          className="text-xs text-muted-foreground"
          checked={negated}
          onCheckedChange={(checked) => setNegated(checked === true)}
        >
          Negate (keep these files)
        </CheckboxGroup>
        <Button type="submit" size="sm" disabled={busy || !isValidPattern(pattern)}>
          <PlusIcon />
          Add rule
        </Button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <GitignorePicker selected={templates} onChange={setTemplates} className="w-64" />
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || templates.length === 0}
          onClick={() => {
            onAddTemplates(buildGitignore(templates));
            setTemplates([]);
          }}
        >
          <PlusIcon />
          Add templates
        </Button>
      </div>
    </div>
  );
}
