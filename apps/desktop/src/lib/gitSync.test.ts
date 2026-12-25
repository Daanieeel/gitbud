import { afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from "bun:test";

interface ToastOptions {
  description?: string;
  cancel?: { onClick: () => void };
}
const calls: { kind: string; message?: string; options?: ToastOptions }[] = [];
const record = (kind: string) => (message?: string, options?: ToastOptions) => {
  calls.push({ kind, message, options });
};
const toast = Object.assign(record("plain"), {
  loading: record("loading"),
  success: record("success"),
  error: record("error"),
  dismiss: record("dismiss"),
});

let emit: ((event: { payload: { line: string } }) => void) | null = null;
let listenFails = false;
const unlisten = mock(() => {});
const channels: string[] = [];

void mock.module("sonner", () => ({ toast }));
void mock.module("@tauri-apps/api/event", () => ({
  listen: async (channel: string, handler: typeof emit) => {
    if (listenFails) throw new Error("no event system");
    channels.push(channel);
    emit = handler;
    return unlisten;
  },
}));
const notify = mock(async (_title: string, _body: string) => {});
void mock.module("@/lib/notify", () => ({ notify }));

const { api } = await import("@/lib/tauri");
const { useNetworkStore } = await import("@/store/useNetworkStore");
const { runGitSync } = await import("./gitSync");

const cancel = spyOn(api, "cancelGitOperation");
const options = { description: "Pushing…", doneMessage: "Pushed" };
const last = () => calls.at(-1)!;
const never = () => new Promise<void>(() => {});
/** Lets the awaited subscription inside `runGitSync` finish. */
const tick = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  calls.length = 0;
  channels.length = 0;
  listenFails = false;
  unlisten.mockClear();
  notify.mockClear();
  cancel.mockReset();
  cancel.mockImplementation(async () => {});
});

afterEach(() => {
  jest.useRealTimers();
});

describe("runGitSync", () => {
  test("shows progress lines, then success, and unsubscribes", async () => {
    let finish = () => {};
    const running = runGitSync("/a repo", () => new Promise<void>((r) => (finish = r)), options);
    await tick();
    emit!({ payload: { line: "Counting objects" } });
    expect(last().options?.description).toBe("Counting objects");
    finish();
    await running;
    expect(last()).toMatchObject({ kind: "success", message: "Pushed" });
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(channels[0]).toMatch(/^git:\/\/[A-Za-z0-9_-]+$/);
    expect(notify).not.toHaveBeenCalled();
  });

  test("only dismisses the toast without options", async () => {
    await runGitSync("/r", async () => {});
    expect(last().kind).toBe("dismiss");
  });

  test("reports a failure once per distinct line and resolves", async () => {
    await runGitSync("/r", () => Promise.reject("fatal: x\nfatal: x\nhint: y"), options);
    expect(last()).toMatchObject({ kind: "error", message: "fatal: x\nhint: y" });
  });

  test("turns network failures into a readable message", async () => {
    await runGitSync("/r", () => Promise.reject("Could not resolve host: github.com"), options);
    expect(last().message).toContain("Couldn't reach GitHub");
  });

  test("lets the caller handle an error itself", async () => {
    const onError = mock(() => true);
    await runGitSync("/r", () => Promise.reject("diverged"), { ...options, onError });
    expect(onError).toHaveBeenCalledWith("diverged");
    expect(last().kind).toBe("dismiss");
    expect(calls.some((c) => c.kind === "error")).toBe(false);
  });

  test("reports an action that throws before returning a promise", async () => {
    await runGitSync(
      "/r",
      () => {
        throw new Error("boom");
      },
      options,
    );
    expect(last()).toMatchObject({ kind: "error", message: "Error: boom" });
  });

  test("still runs the operation when progress events are unavailable", async () => {
    listenFails = true;
    const action = mock(async () => {});
    await runGitSync("/r", action, options);
    expect(action).toHaveBeenCalled();
    expect(last().kind).toBe("success");
  });

  test("cancels the backend operation from the toast, even if cancelling fails", async () => {
    cancel.mockImplementation(() => Promise.reject("nothing running"));
    const running = runGitSync("/r", never, options);
    await tick();
    calls[0].options!.cancel!.onClick();
    await running;
    expect(cancel).toHaveBeenCalledWith("/r");
    expect(last()).toMatchObject({ kind: "plain", message: "Pushing cancelled" });
  });

  test("gives up after the timeout and cancels", async () => {
    jest.useFakeTimers();
    const running = runGitSync("/r", never, options);
    await tick();
    jest.advanceTimersByTime(90_000);
    await running;
    expect(cancel).toHaveBeenCalledWith("/r");
    expect(last().message).toContain("timed out after 90s");
    expect(useNetworkStore.getState()).toBeDefined();
  });

  test("notifies when a slow operation finishes", async () => {
    let now = 0;
    const clock = spyOn(Date, "now").mockImplementation(() => now);
    await runGitSync(
      "/r",
      async () => {
        now = 5000;
      },
      { ...options, repoName: "repo" },
    );
    clock.mockRestore();
    expect(notify).toHaveBeenCalledWith("Pushed", "repo");
  });
});
