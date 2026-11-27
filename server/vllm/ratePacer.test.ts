// 초당 호출 제한이 있는 모델 서버(K-EXAONE 2.5 = 초당 1회)에 맞춰 호출 간격을 두고,
// 짧은 429 는 기다렸다 다시 보내는지 검사. `npm test` 로 돈다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qwen-web-pacer-test-"));
process.on("exit", () => fs.rmSync(dataDir, { recursive: true, force: true }));
process.env.DATA_DIR = dataDir;
process.env.VLLM_ENDPOINTS = "mock|http://mock-vllm/v1";
process.env.MODEL_CAPABILITY_PROBE = "0";
delete process.env.REASONING_PROFILES; // 기본값(k-exaone=fixed)을 본다.

const { pacedFetch, resetPacesForTests } = await import("./ratePacer.js");
const { streamChatCompletion } = await import("./client.js");

let passed = 0;
const failures: string[] = [];
function check(name: string, condition: unknown, detail = ""): void {
  if (condition) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("server/vllm/ratePacer.ts");

/** 가짜 서버: 부를 때마다 handler 가 응답을 정한다. 호출 시각을 남긴다. */
let calls: Array<{ url: string; at: number; body: string }> = [];
let handler: (n: number) => Response = () => new Response("{}", { status: 200 });
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (init?.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
  calls.push({ url, at: Date.now(), body: typeof init?.body === "string" ? init.body : "" });
  return handler(calls.length);
}) as typeof fetch;

function reset(next: (n: number) => Response): void {
  resetPacesForTests();
  calls = [];
  handler = next;
}
const auth = { headers: { authorization: "Bearer test" } };

// 1. 제한을 모르는 서버는 그냥 바로 보낸다.
{
  reset(() => new Response("{}", { status: 200 }));
  const t0 = Date.now();
  await Promise.all([pacedFetch("http://a.test/v1/x", auth), pacedFetch("http://a.test/v1/x", auth)]);
  check("unknown server: no waiting", Date.now() - t0 < 100, `${Date.now() - t0}ms`);
}

// 2. 헤더로 초당 한도를 알려 주면 그 간격을 둔다(초당 10회 → 100ms + 여유).
{
  reset(() => new Response("{}", { status: 200, headers: { "x-second-rate-limit": "10" } }));
  await pacedFetch("http://b.test/v1/x", auth);
  await Promise.all([pacedFetch("http://b.test/v1/tokenize", auth), pacedFetch("http://b.test/v1/chat", auth)]);
  const gaps = calls.slice(1).map((c, i) => c.at - calls[i]!.at);
  check("announced limit spaces every later call", gaps.every((g) => g >= 140), JSON.stringify(gaps));
  // 키가 다르면 한도도 따로다.
  const t0 = Date.now();
  await pacedFetch("http://b.test/v1/x", { headers: { authorization: "Bearer other" } });
  check("another key on the same host is not held back", Date.now() - t0 < 100, `${Date.now() - t0}ms`);
}

// 3. 초당 제한 429(retry-after: 1)는 기다렸다 다시 보낸다.
{
  reset((n) =>
    n === 1
      ? new Response('{"error":{"message":"second limit(1), called 1 times per second"}}', { status: 429, headers: { "retry-after": "1" } })
      : new Response('{"ok":true}', { status: 200 }),
  );
  const res = await pacedFetch("http://c.test/v1/chat/completions", auth);
  check("per-second 429 is retried and succeeds", res.status === 200 && calls.length === 2, `${res.status} after ${calls.length} calls`);
  check("the retry waits at least the Retry-After", calls[1]!.at - calls[0]!.at >= 950, `${calls[1]!.at - calls[0]!.at}ms`);
}

// 4. 헤더 없이 본문만 초당 제한을 말해도 다시 보낸다.
{
  reset((n) => (n === 1 ? new Response("second limit(1)", { status: 429 }) : new Response("{}", { status: 200 })));
  const res = await pacedFetch("http://d.test/v1/chat/completions", auth);
  check("per-second 429 without Retry-After is retried", res.status === 200 && calls.length === 2);
}

// 5. 하루 한도처럼 오래 기다려야 하는 429 는 다시 보내지 않고, 본문을 그대로 돌려준다.
{
  const body = '{"error":{"message":"day limit(100)"}}';
  reset(() => new Response(body, { status: 429, headers: { "retry-after": "3600" } }));
  const t0 = Date.now();
  const res = await pacedFetch("http://e.test/v1/chat/completions", auth);
  check("quota 429 is returned at once", res.status === 429 && calls.length === 1 && Date.now() - t0 < 100);
  check("its message reaches the caller intact", (await res.text()) === body);
}

// 6. 계속 429 면 3번까지만 다시 보낸다.
{
  reset(() => new Response("second limit(1)", { status: 429, headers: { "retry-after": "1" } }));
  const res = await pacedFetch("http://f.test/v1/chat/completions", auth);
  check("retries stop after three", res.status === 429 && calls.length === 4, String(calls.length));
}

// 7. 기다리는 사이에 중지하면 바로 끝난다.
{
  reset(() => new Response("{}", { status: 200, headers: { "x-second-rate-limit": "1" } }));
  await pacedFetch("http://g.test/v1/x", auth);
  const controller = new AbortController();
  const pending = pacedFetch("http://g.test/v1/x", { ...auth, signal: controller.signal });
  setTimeout(() => controller.abort(), 50);
  const t0 = Date.now();
  const outcome = await pending.then(
    () => "resolved",
    (err: Error) => err.name,
  );
  check("abort during the wait rejects with AbortError", outcome === "AbortError" && Date.now() - t0 < 500, `${outcome} ${Date.now() - t0}ms`);
}

// 8. "fixed" 모델(기본값 k-exaone)에는 어떤 호출이든 추론 필드를 보내지 않는다.
{
  const sse = () =>
    new Response('data: {"choices":[{"delta":{"content":"2"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  const endpoint = { label: "mock", baseUrl: "http://h.test/v1", apiKey: "" };
  const send = async (model: string) => {
    reset(sse);
    const stream = await streamChatCompletion(
      {
        model,
        messages: [{ role: "user", content: "1+1?" }],
        stream: true,
        temperature: 0.2,
        top_p: 0.9,
        max_tokens: 16,
        presence_penalty: 0,
        frequency_penalty: 0,
        chat_template_kwargs: { enable_thinking: false },
        thinking_token_budget: 256,
      },
      new AbortController().signal,
      endpoint,
    );
    for await (const _chunk of stream) {
      // drain
    }
    return JSON.parse(calls[0]!.body) as Record<string, unknown>;
  };
  const exaone = await send("k-exaone_v2.5");
  check(
    "K-EXAONE gets neither chat_template_kwargs nor thinking_token_budget",
    !("chat_template_kwargs" in exaone) && !("thinking_token_budget" in exaone),
    JSON.stringify(Object.keys(exaone)),
  );
  const qwen = await send("Qwen/Qwen3.8-27B");
  check("other models keep them", "chat_template_kwargs" in qwen && "thinking_token_budget" in qwen, JSON.stringify(Object.keys(qwen)));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
