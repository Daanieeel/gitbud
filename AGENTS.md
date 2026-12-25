Bun/Turborepo monorepo: the desktop app is `apps/desktop/` (its `src/` is what `@/*` resolves to below), shared UI components + Tailwind theme are `packages/ui/` (imported as `@gitbud/ui/*`).

Never use en/em dashes in texts

Design system: tokens live in `packages/ui/src/theme.css`, elevation, fonts and radii in `packages/ui/src/styles.css`, the classes of the primitives in `packages/ui/src/classes.ts`. Compose the primitives in `packages/ui`, never restyle them at a call site:

- Controls and fields are `bg-raised` with `border-input` and `shadow-control`; floating layers use `shadow-popover`, dialogs `shadow-dialog`, panes `border bg-card shadow-card`.
- Focus is `focus-ring`. Control and menu text is `text-ui`. Status text is `text-positive`, `text-caution`, `text-warning` or `text-destructive`, always paired with an icon or label.
- Tabs are underlined labels on a hairline (see `TabBar`). No uppercase or wide letter spacing.
- Icon-only buttons always get a tooltip. Everything must work in both the light and the dark theme.

Make sure that [ALL_FEATURES.md](ALL_FEATURES.md) stays up to date

Avoid nested/chained ternaries for a "first matching reason" value (e.g. a disabled-button explanation with several possible causes). Use `firstMatch` from `@/lib/utils` with an ordered `[condition, value]` list instead — it's generic over the value type, so each entry keeps its own literal type and the tuple shape (`[boolean, T]`) is checked at compile time, rather than hand-rolling `.find(...)?.[1]`:

```ts
import { firstMatch } from "@/lib/utils";

const disabledReason = firstMatch([
  [!hasOtherBranch, "No branch to open into"],
  [!hasCommits, "No commits yet"],
  [!hasPushedCommit, "Need at least one pushed commit"],
]);
```

No `switch`, no if-else chains, no ternary chains for value-per-case logic. Use a map, key = matched value:

```ts
type Status = "open" | "closed" | "merged";

const labels: Record<Status, string> = { open: "Open", closed: "Closed", merged: "Merged" };
const label = labels[status];
```

Same for behavior, map key to an inline function:

```ts
type Status = "open" | "closed" | "merged";

const handlers: Record<Status, (item: PullRequest) => void> = {
  open: (item: PullRequest) => openBranch(item),
  closed: (item: PullRequest) => reopenIssue(item),
  merged: (item: PullRequest) => showDiff(item),
};
handlers[status](item);
```
