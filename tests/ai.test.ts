import assert from "node:assert/strict";
import { test } from "node:test";

import { runAiReview } from "../lib/ai";
import { analyzeDiff } from "../lib/analyze";
import { findSample } from "../lib/samples";

const sample = (id: string) => {
  const found = findSample(id);
  assert.ok(found, `missing fixture ${id}`);
  return found;
};

function stubFetch(replies: (() => Response)[]) {
  const original = globalThis.fetch;
  const sent: Record<string, unknown>[] = [];
  let calls = 0;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    const reply = replies[calls] ?? replies[replies.length - 1];
    calls += 1;
    return reply();
  }) as typeof fetch;
  return {
    sent,
    calls: () => calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function completion(content: unknown): Response {
  return jsonResponse(200, {
    choices: [{ message: { role: "assistant", content: JSON.stringify(content) } }],
  });
}

function withEnv(values: Record<string, string | undefined>): () => void {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

test("a provider that rejects response_format gets one retry without it", async () => {
  const restoreEnv = withEnv({
    OPENAI_API_KEY: "test-key",
    JARVIS_AI_BASE_URL: "https://provider.test/v1",
    JARVIS_AI_MODEL: "strict-model",
  });
  const fetchStub = stubFetch([
    () =>
      jsonResponse(400, {
        error: { message: "response_format is not supported by this model" },
      }),
    () =>
      completion({
        summary: "Session validation moved into a shared helper.",
        questions: ["Does the edge middleware runtime support the new helper?"],
        callouts: [
          { file: "src/auth/session.ts", note: "Expiry check moved here." },
          { file: "src/auth/tokens.ts", note: "Not part of the diff." },
        ],
        confidence: "medium",
      }),
  ]);

  try {
    const fixture = sample("auth-session");
    const result = await runAiReview(fixture.diff, analyzeDiff(fixture.diff));

    assert.equal(fetchStub.calls(), 2, "expected exactly one retry");
    assert.ok(fetchStub.sent[0].response_format, "first attempt should request JSON mode");
    assert.equal("response_format" in fetchStub.sent[1], false, "retry must drop response_format");
    assert.equal(fetchStub.sent[1].model, "strict-model");

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.model, "strict-model");
    assert.equal(result.review.summary, "Session validation moved into a shared helper.");
    assert.equal(result.review.questions.length, 1);
    assert.deepEqual(
      result.review.callouts.map((callout) => callout.file),
      ["src/auth/session.ts"],
    );
    assert.equal(result.droppedCallouts, 1, "the invented file must be dropped");
  } finally {
    fetchStub.restore();
    restoreEnv();
  }
});

test("repeated callouts for one file collapse to the first note", async () => {
  const restoreEnv = withEnv({
    OPENAI_API_KEY: "test-key",
    JARVIS_AI_BASE_URL: "https://provider.test/v1",
  });
  const fetchStub = stubFetch([
    () =>
      completion({
        summary: "Expiry checks are wired into middleware.",
        questions: [],
        callouts: [
          { file: "src/auth/session.ts", note: "Expiry verification was relaxed." },
          { file: "src/auth/session.ts", note: "This duplicate must not appear." },
          { file: "src/middleware.ts", note: "Rejects expired sessions now." },
          { file: "src/auth/session.ts", note: "Third mention is also a duplicate." },
        ],
        confidence: "medium",
      }),
  ]);

  try {
    const fixture = sample("auth-session");
    const result = await runAiReview(fixture.diff, analyzeDiff(fixture.diff));

    assert.equal(fetchStub.calls(), 1);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(
      result.review.callouts.map((callout) => callout.file),
      ["src/auth/session.ts", "src/middleware.ts"],
    );
    assert.equal(result.review.callouts[0].note, "Expiry verification was relaxed.");
    assert.equal(result.droppedCallouts, 0, "duplicates are collapsed, not counted as invented");
  } finally {
    fetchStub.restore();
    restoreEnv();
  }
});

test("a second rejection after the fallback is reported, not retried forever", async () => {
  const restoreEnv = withEnv({
    OPENAI_API_KEY: "test-key",
    JARVIS_AI_BASE_URL: "https://provider.test/v1",
  });
  const fetchStub = stubFetch([() => jsonResponse(400, { error: { message: "bad request" } })]);

  try {
    const fixture = sample("auth-session");
    const result = await runAiReview(fixture.diff, analyzeDiff(fixture.diff));

    assert.equal(fetchStub.calls(), 2, "only the single fallback retry is allowed");
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.code, "ai_provider_error");
    assert.equal(result.status, 502);
  } finally {
    fetchStub.restore();
    restoreEnv();
  }
});
