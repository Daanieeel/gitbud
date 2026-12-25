import { expect, test } from "bun:test";
import { isGitHubCheckUrl } from "./openCheck";

test("only GitHub checks open in-app", () => {
  const repo = "https://github.com/octo/app";
  expect(isGitHubCheckUrl(`${repo}/actions/runs/1/job/22?pr=3`)).toBe(true);
  expect(isGitHubCheckUrl(`${repo}/runs/33`)).toBe(true);
  expect(isGitHubCheckUrl("https://app.netlify.com/projects/app/deploys/6b2d")).toBe(false);
  expect(isGitHubCheckUrl("https://ci.example.com/runs/33")).toBe(false);
  expect(isGitHubCheckUrl("")).toBe(false);
});
