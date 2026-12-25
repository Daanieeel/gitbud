interface Throttled {
  call: () => void;
  cancel: () => void;
}

/** Runs `run` at most once every `intervalMs`. A call that comes too early isn't lost: it runs
 * once the interval is over. */
export function throttle(run: () => void, intervalMs: number): Throttled {
  let lastRunAt = Number.NEGATIVE_INFINITY;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const fire = () => {
    timer = null;
    lastRunAt = Date.now();
    run();
  };
  return {
    call: () => {
      if (timer !== null) return;
      const wait = lastRunAt + intervalMs - Date.now();
      if (wait <= 0) fire();
      else timer = setTimeout(fire, wait);
    },
    cancel: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
