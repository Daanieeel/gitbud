import { describe, expect, it } from "bun:test";
import { throttle } from "./throttle";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("throttle", () => {
  it("runs at once, then folds early calls into one later run", async () => {
    let runs = 0;
    const { call } = throttle(() => (runs += 1), 40);
    call();
    call();
    call();
    expect(runs).toBe(1);
    await sleep(80);
    expect(runs).toBe(2);
  });

  it("drops the pending run when cancelled", async () => {
    let runs = 0;
    const { call, cancel } = throttle(() => (runs += 1), 40);
    call();
    call();
    cancel();
    await sleep(80);
    expect(runs).toBe(1);
  });
});
