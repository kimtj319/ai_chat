/**
 * Keeps calls to a rate-limited model server inside its per-second limit.
 *
 * Measured on api.exaone.ai (K-EXAONE 2.5, 2026-11-09): one request per second
 * per key (`x-second-rate-limit: 1`), 60 per minute, 100 per day. A turn opens
 * with /tokenize and then /chat/completions within the same second, so the
 * answer itself came back 429 "second limit(1), called 1 times per second" —
 * while the same request from curl, alone, succeeded.
 *
 * Every model-server call goes through pacedFetch. A server that announces a
 * per-second limit in its headers gets its calls spaced to fit it; a 429 that a
 * short wait will clear (Retry-After of a few seconds) is waited out and sent
 * again. A day or minute quota that is used up is returned as it is: waiting
 * cannot fix that, and the person should see the server's own message.
 */

/** Sent again at most this many times after a per-second 429. */
const MAX_RETRIES = 3;
/** A Retry-After longer than this is a quota, not a burst: not waited out. */
const MAX_RETRY_AFTER_MS = 5_000;
/** Margin on top of the announced interval, for clock and network jitter. */
const SPACING_MARGIN_MS = 50;

interface Pace {
  intervalMs: number;
  nextAt: number;
}

const paces = new Map<string, Pace>();

/** Limits are per key on a host, so both name the pace. */
function paceKey(url: string, headers: RequestInit["headers"]): string {
  const auth = new Headers(headers).get("authorization") ?? "";
  return `${new URL(url).host}|${auth}`;
}

function sleep(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const abortError = () => Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Reserves the next slot for this server and waits for it. Unknown servers go straight through. */
async function waitTurn(key: string, signal: AbortSignal | null | undefined): Promise<void> {
  const pace = paces.get(key);
  if (!pace) return;
  const now = Date.now();
  const at = Math.max(now, pace.nextAt);
  pace.nextAt = at + pace.intervalMs;
  await sleep(at - now, signal);
}

function learn(key: string, headers: Headers): void {
  const perSecond = Number(headers.get("x-second-rate-limit"));
  if (!Number.isFinite(perSecond) || perSecond <= 0) return;
  const intervalMs = Math.ceil(1000 / perSecond) + SPACING_MARGIN_MS;
  const pace = paces.get(key);
  if (pace) pace.intervalMs = intervalMs;
  else paces.set(key, { intervalMs, nextAt: Date.now() + intervalMs });
}

/** How long a 429 asks to wait, or null when it is not a short per-second refusal. */
function burstWaitMs(res: Response, body: string): number | null {
  const retryAfter = res.headers.get("retry-after");
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (!Number.isFinite(seconds)) return null;
    return seconds * 1000 <= MAX_RETRY_AFTER_MS ? Math.max(seconds * 1000, 1000) : null;
  }
  // No header: only a refusal that names the per-second limit is worth a retry.
  return /second limit|per second/i.test(body) ? 1000 + SPACING_MARGIN_MS : null;
}

/** fetch, paced to the server's per-second limit and retried through a burst 429. */
export async function pacedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const key = paceKey(url, init.headers);
  for (let attempt = 0; ; attempt++) {
    await waitTurn(key, init.signal);
    const res = await fetch(url, init);
    learn(key, res.headers);
    if (res.status !== 429 || attempt >= MAX_RETRIES) return res;
    const body = await res.text().catch(() => "");
    const waitMs = burstWaitMs(res, body);
    if (waitMs === null) return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    console.warn(`[vllm] ${new URL(url).host} answered 429 (per-second limit); retrying in ${waitMs}ms (${attempt + 1}/${MAX_RETRIES})`);
    // Everything else bound for this server waits behind the retry too.
    const pace = paces.get(key) ?? { intervalMs: waitMs, nextAt: 0 };
    pace.nextAt = Math.max(pace.nextAt, Date.now() + waitMs);
    paces.set(key, pace);
  }
}

/** For the tests: forget every learned limit. */
export function resetPacesForTests(): void {
  paces.clear();
}
