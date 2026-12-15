// Public standings only. Delayed responses use the existing retry policy.
export const boardRefreshLimit = 24;
const cacheMs = 5 * 60 * 1000;

export function scheduleBoardRefresh(signal, sync, onRefresh) {
  if (signal.aborted || sync?.stale !== false || sync.retryAfterSeconds != null ||
      typeof sync.asOf !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(sync.asOf)) return null;
  const fetched = Date.parse(sync.asOf);
  const age = Date.now() - fetched;
  // Permit a small phone/server clock difference. Never spin on expired data.
  if (!Number.isFinite(fetched) || age > cacheMs || age < -10000 ||
      new Date(fetched).toISOString() !== sync.asOf.replace(/(T\d\d:\d\d:\d\d)Z$/, '$1.000Z')) return null;

  // Use the server's original successful read, including cache hits. Spread
  // simultaneous spectators over ten seconds after that shared cache expires.
  const due = fetched + cacheMs + 2000 + Math.floor(Math.random() * 10000);
  let timer;
  let finished = false;
  function cancel() {
    finished = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
    signal.removeEventListener('abort', cancel);
  }
  function check() {
    clearTimeout(timer);
    if (finished || signal.aborted || document.visibilityState !== 'visible') return;
    const remaining = due - Date.now();
    if (remaining > 0) {
      timer = setTimeout(check, remaining);
      return;
    }
    cancel();
    onRefresh();
  }
  signal.addEventListener('abort', cancel, { once: true });
  document.addEventListener('visibilitychange', check);
  check();
  return cancel;
}
