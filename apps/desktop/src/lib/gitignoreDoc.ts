/** Editing a `.gitignore` as rows. Every operation returns new text in which the lines it did not
 * touch, and all line endings, are exactly as before. */

import { detectEol, splitLines } from "./merge3";

export interface Rule {
  /** Zero based line number. */
  line: number;
  /** Without the leading `!` of a negation and the `#` of a disabled rule. */
  pattern: string;
  negated: boolean;
  enabled: boolean;
}

export interface RuleGroup {
  /** The comment lines heading the group. */
  comments: { line: number; text: string }[];
  rules: Rule[];
}

export interface RuleInput {
  pattern: string;
  negated: boolean;
}

interface Line {
  body: string;
  eol: string;
}

/** A rule switched off: `#` directly followed by the pattern. A comment has a space there. */
const DISABLED = /^#(?![\s#])(?:\\ |\S)+$/;

function toLines(text: string): Line[] {
  return splitLines(text).map((line) => {
    const eol = line.match(/\r?\n$/)?.[0] ?? "";
    return { body: line.slice(0, line.length - eol.length), eol };
  });
}

function fromLines(lines: Line[]): string {
  return lines.map((l) => l.body + l.eol).join("");
}

function parseRule(body: string, line: number): Rule | null {
  const enabled = !body.startsWith("#");
  if (!enabled && !DISABLED.test(body)) return null;
  const rest = enabled ? body : body.slice(1);
  if (rest.trim() === "") return null;
  const negated = rest.startsWith("!");
  return { line, pattern: negated ? rest.slice(1) : rest, negated, enabled };
}

/** A comment block heads a group, and a blank line ends it. */
export function parseGroups(text: string): RuleGroup[] {
  const groups: RuleGroup[] = [];
  let open: RuleGroup | null = null;
  const start = (): RuleGroup => {
    const group: RuleGroup = { comments: [], rules: [] };
    groups.push(group);
    return group;
  };
  toLines(text).forEach(({ body }, line) => {
    if (body.trim() === "") {
      open = null;
      return;
    }
    const rule = parseRule(body, line);
    if (rule) {
      open ??= start();
      open.rules.push(rule);
      return;
    }
    if (!open || open.rules.length > 0) open = start();
    open.comments.push({ line, text: body.replace(/^#\s?/, "") });
  });
  return groups;
}

/** The line for a rule. A typed leading `!` negates, a leading `#` is taken literally. */
function ruleBody({ pattern, negated }: RuleInput): string {
  const bang = pattern.startsWith("!");
  const bare = bang ? pattern.slice(1) : pattern;
  const literal = bare.startsWith("#") ? `\\${bare}` : bare;
  return `${negated || bang ? "!" : ""}${literal}`;
}

export function isValidPattern(pattern: string): boolean {
  const bare = pattern.replace(/^!/, "").trim();
  return bare !== "" && bare !== "/" && !/[\r\n]/.test(pattern);
}

function replaceLine(text: string, line: number, body: (old: string) => string): string {
  return fromLines(toLines(text).map((l, i) => (i === line ? { ...l, body: body(l.body) } : l)));
}

export function updateRule(text: string, line: number, input: RuleInput): string {
  return replaceLine(text, line, (old) => `${DISABLED.test(old) ? "#" : ""}${ruleBody(input)}`);
}

export function updateComment(text: string, line: number, comment: string): string {
  return replaceLine(text, line, () => `# ${comment}`);
}

export function toggleRule(text: string, line: number): string {
  return replaceLine(text, line, (old) => {
    if (DISABLED.test(old)) return old.slice(1);
    // Escaped spaces mean the same to git and keep the line recognisable as a disabled rule.
    return `#${old.trimEnd().replace(/(?<!\\) /g, "\\ ")}`;
  });
}

export function deleteLine(text: string, line: number): string {
  return fromLines(toLines(text).filter((_, i) => i !== line));
}

/** Puts `bodies` before line `at`, ending them like the rest of the file. */
function insert(text: string, at: number, bodies: string[]): string {
  const lines = toLines(text);
  const eol = detectEol(text);
  const last = lines.at(-1);
  const unterminated = at >= lines.length && last !== undefined && last.eol === "";
  if (unterminated) lines[lines.length - 1] = { ...last, eol };
  const added: Line[] = bodies.map((body) => ({ body, eol }));
  // A file without a final newline stays one.
  if (unterminated) added[added.length - 1].eol = "";
  lines.splice(at, 0, ...added);
  return fromLines(lines);
}

export function addRule(text: string, input: RuleInput, comment = ""): string {
  const bodies = comment.trim() ? [`# ${comment.trim()}`, ruleBody(input)] : [ruleBody(input)];
  const lines = toLines(text);
  // A commented rule starts its own group.
  if (bodies.length > 1 && lines.length > 0 && lines.at(-1)?.body !== "") bodies.unshift("");
  return insert(text, lines.length, bodies);
}

/** Appends a block such as a template, separated by a blank line. */
export function appendBlock(text: string, block: string): string {
  const bodies = block.replace(/\n+$/, "").split("\n");
  const lines = toLines(text);
  if (lines.length > 0 && lines.at(-1)?.body !== "") bodies.unshift("");
  const result = insert(text, lines.length, bodies);
  return result.endsWith("\n") ? result : result + detectEol(text);
}

/** Moves a rule past its neighbouring rule. Line endings stay where they are. */
export function moveRule(text: string, line: number, direction: -1 | 1): string {
  const lines = toLines(text);
  const rules = parseGroups(text).flatMap((g) => g.rules.map((r) => r.line));
  const target = rules[rules.indexOf(line) + direction];
  if (!rules.includes(line) || target === undefined) return text;
  const bodies = lines.map((l) => l.body);
  const [moved] = bodies.splice(line, 1);
  bodies.splice(target, 0, moved);
  return fromLines(lines.map((l, i) => ({ body: bodies[i], eol: l.eol })));
}
