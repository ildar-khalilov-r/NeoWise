import assert from "node:assert/strict";
import { once } from "node:events";
import { performance } from "node:perf_hooks";
import { after, before, test } from "node:test";
import { createAppServer } from "./server.mjs";

const server = createAppServer();
let endpoint;

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  endpoint = `http://127.0.0.1:${server.address().port}/api/triage`;
});

after(() => new Promise((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
}));

async function post(body) {
  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

test("returns a validated topic and draft for a synthetic delivery request", async () => {
  const response = await post(JSON.stringify({ text: "Уточните срок доставки." }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready",
    topic: "delivery",
    draft: "Спасибо за обращение. Уточним детали заявки.",
  });
});

for (const [description, body] of [
  ["malformed JSON", "{"],
  ["null JSON", "null"],
  ["missing text", "{}"],
  ["non-string text", '{"text":42}'],
  ["empty text", '{"text":""}'],
  ["whitespace-only text", JSON.stringify({ text: " \t\n " })],
]) {
  test(`rejects ${description}`, async () => {
    const response = await post(body);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { status: "invalid_input" });
  });
}

const manualReview = { status: "manual_review", topic: null, draft: null };

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`returns manual review for ${marker}`, async () => {
    const response = await post(JSON.stringify({ text: `Проверка ${marker}` }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), manualReview);
  });
}

test("returns manual review when the model exceeds its deadline", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout");
  const started = performance.now();
  const response = await post(JSON.stringify({ text: "Проверка [timeout]" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), manualReview);
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[300]]);
  const elapsed = performance.now() - started;
  assert.ok(elapsed >= 250 && elapsed < 1_000, `Timeout response took ${elapsed.toFixed(0)} ms`);
});
