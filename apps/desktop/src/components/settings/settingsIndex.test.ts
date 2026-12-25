import { describe, expect, test } from "bun:test";
import { PAGES, PAGE_ORDER, searchSettings, settingEntry } from "./settingsIndex";

describe("searchSettings", () => {
  test("finds settings across pages", () => {
    const hits = searchSettings("diff");
    expect(hits.has("diff-algorithm")).toBe(true);
    expect(hits.has("diff-font-size")).toBe(true);
    expect(searchSettings("cache").has("memory-usage")).toBe(true);
  });

  test("needs every word, case-insensitively", () => {
    expect([...searchSettings("THEME dark")]).toEqual(["theme"]);
    expect(searchSettings("theme xyzzy").size).toBe(0);
  });
});

test("every page is in the navigation and has settings", () => {
  expect([...PAGE_ORDER].sort()).toEqual(Object.keys(PAGES).sort());
  const used = new Set([...searchSettings("")].map((id) => settingEntry(id).page));
  expect([...used].sort()).toEqual(Object.keys(PAGES).sort());
});
