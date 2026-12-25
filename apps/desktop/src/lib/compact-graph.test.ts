import { describe, expect, test } from "bun:test";
import { toMainlineCommits } from "./compact-graph";
import type { CommitEntry } from "./types";

function commit(oid: string, ...parent_ids: string[]): CommitEntry {
  // SAFETY: the graph code reads only the fields set here.
  return {
    oid,
    parent_ids,
    lane: 3,
    parent_lanes: parent_ids.map((_, i) => i),
    active_lanes: [0, 1, 2],
  } as CommitEntry;
}

const oids = (commits: CommitEntry[]) => commits.map((c) => c.oid);

describe("toMainlineCommits", () => {
  test("handles an empty log", () => {
    expect(toMainlineCommits([])).toEqual([]);
  });

  test("follows first parents and flattens every lane", () => {
    const result = toMainlineCommits([
      commit("m", "a", "f"),
      commit("f", "a"),
      commit("a", "root"),
      commit("root"),
    ]);
    expect(oids(result)).toEqual(["m", "a", "root"]);
    expect(result.map((c) => c.lane)).toEqual([0, 0, 0]);
    expect(result.map((c) => c.parent_lanes)).toEqual([[0], [0], []]);
    expect(result.every((c) => c.active_lanes.length === 1)).toBe(true);
  });

  test("drops every other parent of an octopus merge", () => {
    const result = toMainlineCommits([
      commit("o", "a", "x", "y"),
      commit("x", "a"),
      commit("y", "a"),
      commit("a"),
    ]);
    expect(oids(result)).toEqual(["o", "a"]);
  });

  test("stops where the loaded page ends", () => {
    const result = toMainlineCommits([commit("b", "a"), commit("a", "unloaded")]);
    expect(oids(result)).toEqual(["b", "a"]);
    expect(result[1].parent_lanes).toEqual([]);
  });

  test("survives a cycle and does not change its input", () => {
    const input = [commit("a", "b"), commit("b", "a")];
    expect(oids(toMainlineCommits(input))).toEqual(["a", "b"]);
    expect(input[0].lane).toBe(3);
  });
});
