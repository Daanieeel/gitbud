import { FileXIcon, UserIcon, UsersIcon } from "lucide-react";
import { Button } from "@gitbud/ui/button";
import { firstMatch } from "@/lib/utils";
import type { ConflictDocument, ConflictSideChoice as Choice } from "@/lib/types";

interface ConflictSideChoiceProps {
  document: ConflictDocument;
  busy: boolean;
  onChoose: (side: Choice) => void;
}

/** Whether a conflict can only be settled for the file as a whole. */
export function needsSideChoice(document: ConflictDocument): boolean {
  return document.binary || !document.ours_exists || !document.theirs_exists;
}

export function ConflictSideChoice({ document, busy, onChoose }: ConflictSideChoiceProps) {
  const { ours_exists: ours, theirs_exists: theirs, binary } = document;
  const explanation = firstMatch([
    [!ours && !theirs, "Both sides deleted or moved this file."],
    [!ours, "You deleted this file, but they changed it."],
    [!theirs, "They deleted this file, but you changed it."],
    [binary, "This file can't be merged line by line. Keep one of the two versions."],
  ]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-muted-foreground">{explanation}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {ours && (
          <Button variant="secondary" disabled={busy} onClick={() => onChoose("ours")}>
            <UserIcon />
            Keep my version
          </Button>
        )}
        {theirs && (
          <Button variant="secondary" disabled={busy} onClick={() => onChoose("theirs")}>
            <UsersIcon />
            Keep their version
          </Button>
        )}
        {(!ours || !theirs) && (
          <Button variant="destructiveGhost" disabled={busy} onClick={() => onChoose("delete")}>
            <FileXIcon />
            Delete the file
          </Button>
        )}
      </div>
    </div>
  );
}
