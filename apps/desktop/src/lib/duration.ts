/** "1h 4m", "2m 5s" or "7s" between two ISO timestamps. A missing end means still running, so it
 * counts up to `now`. `null` when there is no start to measure from. */
export function formatDuration(
  start: string | null,
  end: string | null,
  now = Date.now(),
): string | null {
  if (!start) return null;
  const ms = (end ? Date.parse(end) : now) - Date.parse(start);
  if (Number.isNaN(ms)) return null;
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
