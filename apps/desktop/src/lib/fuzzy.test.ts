import { describe, expect, test } from "bun:test";
import { fuzzyScore } from "./fuzzy";

const score = (needle: string, haystack: string) => fuzzyScore(needle, haystack)!;

describe("fuzzyScore", () => {
  test("scores an empty needle as zero and nothing against an empty haystack", () => {
    expect(fuzzyScore("", "anything")).toBe(0);
    expect(fuzzyScore("", "")).toBe(0);
    expect(fuzzyScore("a", "")).toBeNull();
  });

  test("requires every character in order, ignoring case", () => {
    expect(fuzzyScore("abc", "cab")).toBeNull();
    expect(fuzzyScore("abcd", "abc")).toBeNull();
    expect(fuzzyScore("ABC", "a-b-c")).not.toBeNull();
  });

  test("prefers consecutive runs", () => {
    expect(score("diff", "diff.ts")).toBeGreaterThan(score("diff", "d_i_f_f.ts"));
  });

  test("prefers matches at word and camelCase boundaries", () => {
    expect(score("v", "diff-view")).toBeGreaterThan(score("v", "diffxview"));
    expect(score("v", "diffView")).toBeGreaterThan(score("v", "diffview"));
  });

  test("prefers the shorter of two equal matches", () => {
    expect(score("app", "app.ts")).toBeGreaterThan(score("app", "app.test.fixtures.ts"));
  });

  test("ranks the intended file first", () => {
    expect(score("gtany", "GoToAnything.ts")).toBeGreaterThan(score("gtany", "bigtables/many.ts"));
  });
});
