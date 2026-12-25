import { useState, type FormEvent } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { Input } from "@gitbud/ui/input";
import { isValidPattern } from "@/lib/gitignoreDoc";

interface AddRuleFormProps {
  busy: boolean;
  /** Gets the pattern as typed, a leading `!` included. */
  onAdd: (pattern: string) => void;
}

export function AddRuleForm({ busy, onAdd }: AddRuleFormProps) {
  const [pattern, setPattern] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !isValidPattern(pattern)) return;
    onAdd(pattern);
    setPattern("");
  };

  return (
    <form onSubmit={submit} className="flex min-w-72 flex-1 items-center gap-2">
      <Input
        aria-label="File, folder or pattern to ignore"
        placeholder="Ignore a file, folder or pattern, e.g. *.log"
        value={pattern}
        onChange={(e) => setPattern(e.target.value)}
        className="min-w-0 flex-1"
      />
      <Button type="submit" disabled={busy || !isValidPattern(pattern)}>
        <PlusIcon />
        Add
      </Button>
    </form>
  );
}
