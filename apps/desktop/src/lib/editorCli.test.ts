import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { editorErrorToast } from "./editorCli";
import type { EditorCliStatus } from "./types";

const status = (state: EditorCliStatus["state"]): EditorCliStatus => ({
  state,
  command: "code",
  editor_name: "Visual Studio Code",
});

describe("editorErrorToast", () => {
  test("offers the install only when the CLI is what's missing", () => {
    expect(editorErrorToast("boom", status("missing"))).toEqual({
      message: "boom",
      installLabel: "Install 'code' CLI",
    });
    expect(editorErrorToast("boom", status("installed")).installLabel).toBeNull();
    expect(editorErrorToast("boom", null)).toEqual({ message: "boom", installLabel: null });
  });

  test("says so when the editor itself is missing", () => {
    const shown = editorErrorToast("boom", status("app-missing"));
    expect(shown.message).toContain("Visual Studio Code doesn't seem to be installed");
    expect(shown.installLabel).toBeNull();
  });
});

test("the frontend and Rust editor lists carry the same ids", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const ids = (source: string, pattern: RegExp) =>
    [...source.matchAll(pattern)].map((match) => match[1]).sort();
  const rust = read("../../src-tauri/src/editor_cli.rs").split("#[cfg(test)]")[0];
  expect(ids(rust, /(?:\bid: |jetbrains!\(\s*)"([a-z]+)"/g)).toEqual(
    ids(read("./editors.ts"), /\{ id: "([a-z]+)"/g),
  );
});
