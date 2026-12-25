/** Without any input for this long, nobody is looking: background requests stop until someone is
 * back. */
const IDLE_AFTER_MS = 6 * 60_000;

const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

let lastInteractionAt = Date.now();
const resumers = new Set<() => void>();

function noteInteraction() {
  const now = Date.now();
  const wasIdle = now - lastInteractionAt >= IDLE_AFTER_MS;
  lastInteractionAt = now;
  if (wasIdle) for (const resume of resumers) resume();
}

function isIdle(now = Date.now()): boolean {
  return now - lastInteractionAt >= IDLE_AFTER_MS;
}

/** Whether background requests make sense now: the window is visible and someone is there. */
export function isWatching(): boolean {
  return document.visibilityState === "visible" && !isIdle();
}

/** Calls `resume` whenever the user comes back: to the window, or after being idle. */
export function onReturn(resume: () => void): () => void {
  const onArrival = () => {
    if (document.visibilityState !== "visible") return;
    // Switching to the window is interaction too, even before the first mouse move.
    lastInteractionAt = Date.now();
    resume();
  };
  if (resumers.size === 0) {
    for (const event of EVENTS) {
      document.addEventListener(event, noteInteraction, { passive: true });
    }
  }
  resumers.add(resume);
  window.addEventListener("focus", onArrival);
  document.addEventListener("visibilitychange", onArrival);
  return () => {
    resumers.delete(resume);
    window.removeEventListener("focus", onArrival);
    document.removeEventListener("visibilitychange", onArrival);
    if (resumers.size > 0) return;
    for (const event of EVENTS) document.removeEventListener(event, noteInteraction);
  };
}
