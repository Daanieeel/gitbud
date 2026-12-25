export type RebaseAction = "pick" | "squash" | "fixup" | "drop";

interface AutosquashCommit {
  oid: string;
  summary: string;
}

interface AutosquashRow<T extends AutosquashCommit> {
  commit: T;
  action: RebaseAction;
}

/** `fixup! fixup! x` targets `x`, with the action of the outermost prefix, as in git. */
function parseAutosquashPrefix(
  summary: string,
): { action: "fixup" | "squash"; target: string } | null {
  const match = summary.match(/^(fixup|squash)!\s+(?:(?:fixup|squash)!\s+)*(.+)$/);
  if (!match) return null;
  return { action: match[1] === "squash" ? "squash" : "fixup", target: match[2] };
}

/** `git rebase --autosquash`, applied to an already-built pick list: any commit whose summary
 * starts with `fixup! ` or `squash! ` is moved to immediately follow the commit it names
 * (matched by summary, oldest first — the same order git itself resolves ties in) and marked
 * with the matching action, instead of staying a separate `pick` wherever it happened to land
 * in history. A fixup/squash commit with no match in `rows` (its target isn't part of this
 * rebase) is left alone as a plain pick, same as real git. */
export function applyAutosquash<T extends AutosquashCommit>(
  rows: AutosquashRow<T>[],
): AutosquashRow<T>[] {
  const result: AutosquashRow<T>[] = [];

  for (const row of rows) {
    const parsed = parseAutosquashPrefix(row.commit.summary);
    if (!parsed) {
      result.push(row);
      continue;
    }
    // An exact summary wins over a shortened one, both as git does it.
    const exact = result.findIndex((r) => r.commit.summary === parsed.target);
    const targetIndex =
      exact !== -1
        ? exact
        : result.findIndex(
            (r) =>
              !parseAutosquashPrefix(r.commit.summary) &&
              r.commit.summary.startsWith(parsed.target),
          );
    if (targetIndex === -1) {
      result.push(row);
      continue;
    }
    // Stack after any fixups/squashes already placed on this same target, so a target with
    // multiple fixups keeps them in their original relative order.
    const targetSummary = result[targetIndex].commit.summary;
    let insertAt = targetIndex + 1;
    while (
      insertAt < result.length &&
      targetSummary.startsWith(
        parseAutosquashPrefix(result[insertAt].commit.summary)?.target ?? "\0",
      )
    ) {
      insertAt++;
    }
    result.splice(insertAt, 0, { commit: row.commit, action: parsed.action });
  }

  return result;
}
