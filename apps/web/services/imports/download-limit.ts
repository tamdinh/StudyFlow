const WINDOW_MS = 10 * 60 * 1000;
const MAX_DOWNLOADS = 10;

/**
 * How often each person has had us fetch a link lately, so that nobody can use our server to flood
 * another one. In memory, because the application runs in one process; a restart forgets it.
 */
const recent = new Map<string, number[]>();
const running = new Set<string>();

/** False when this person has to wait. Otherwise `endDownload` has to follow. */
export function startDownload(userId: string, now = Date.now()): boolean {
  for (const [id, times] of recent) {
    if (times.every((time) => now - time >= WINDOW_MS)) recent.delete(id);
  }
  const times = (recent.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);
  if (running.has(userId) || times.length >= MAX_DOWNLOADS) return false;
  recent.set(userId, [...times, now]);
  running.add(userId);
  return true;
}

export function endDownload(userId: string): void {
  running.delete(userId);
}
