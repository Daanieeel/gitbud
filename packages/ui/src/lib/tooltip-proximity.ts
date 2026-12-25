/// Tells every tooltip whether the next one should open at once. That holds right after a
/// tooltip closed, while the pointer is still close to where it was then. Move away or wait and
/// the next one waits its full delay again, so a tooltip never jumps up for something far from
/// the last one you looked at.

/// How far the pointer may travel from where the last tooltip closed, in pixels.
const NEAR_PX = 120;
/// How long after a tooltip closed the next one may still open at once.
const WINDOW_MS = 600;

let instant = false;
let pointer: { x: number; y: number } | null = null;
let anchor = { x: 0, y: 0 };
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;
const subscribers = new Set<() => void>();

function setInstant(next: boolean) {
  if (instant === next) return;
  instant = next;
  for (const notify of subscribers) notify();
}

function end() {
  clearTimeout(timer);
  setInstant(false);
}

function onPointerMove(event: PointerEvent) {
  pointer = { x: event.clientX, y: event.clientY };
  if (instant && Math.hypot(pointer.x - anchor.x, pointer.y - anchor.y) > NEAR_PX) end();
}

/// Call when a tooltip closes.
export function markTooltipClosed() {
  if (!pointer) return;
  anchor = pointer;
  clearTimeout(timer);
  timer = setTimeout(end, WINDOW_MS);
  setInstant(true);
}

export function subscribeTooltipProximity(notify: () => void) {
  subscribers.add(notify);
  if (!listening) {
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    listening = true;
  }
  return () => {
    subscribers.delete(notify);
    if (subscribers.size === 0) {
      document.removeEventListener("pointermove", onPointerMove);
      listening = false;
      end();
    }
  };
}

export function getTooltipInstant() {
  return instant;
}
