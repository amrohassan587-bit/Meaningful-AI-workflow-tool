import assert from "node:assert/strict";
import { test } from "node:test";

import { analyzeDiff } from "../lib/analyze";
import { parseDiff } from "../lib/diff";
import { findSample, SAMPLES } from "../lib/samples";
import { POST as analyzeRoute } from "../app/api/analyze/route";
import { POST as reviewRoute } from "../app/api/review/route";

const sample = (id: string) => {
  const found = findSample(id);
  assert.ok(found, `missing fixture ${id}`);
  return found;
};

function jsonRequest(diff: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ diff }),
  });
}

test("parser counts additions and deletions per file", () => {
  const { files } = parseDiff(sample("test-covered").diff);
  assert.equal(files.length, 2);
  const source = files.find((file) => file.path.endsWith("parseDuration.ts"));
  const testFile = files.find((file) => file.path.endsWith("parseDuration.test.ts"));
  assert.ok(source && testFile);
  assert.equal(source.status, "modified");
  assert.equal(source.additions, 3);
  assert.equal(source.deletions, 1);
  assert.deepEqual(source.flags, []);
  assert.ok(testFile.flags.includes("test"));
});

test("detects added and deleted files", () => {
  const { files } = parseDiff(sample("docs-only").diff);
  const readme = files.find((file) => file.path === "README.md");
  const architecture = files.find((file) => file.path === "docs/architecture.md");
  assert.ok(readme && architecture);
  assert.equal(architecture.status, "added");
  assert.ok(architecture.additions >= 5);
});

test("docs-only diff stays low risk", () => {
  const report = analyzeDiff(sample("docs-only").diff);
  assert.equal(report.tier, "low");
  assert.equal(report.score, 0);
  assert.equal(report.signals.length, 0);
  assert.match(report.headline, /Documentation-only/);
});

test("auth change without tests is flagged with evidence", () => {
  const report = analyzeDiff(sample("auth-session").diff);
  const ids = report.signals.map((signal) => signal.id);
  assert.ok(ids.includes("sensitive-path"));
  assert.ok(ids.includes("missing-tests"));
  assert.equal(report.tier, "moderate");
  const sensitive = report.signals.find((signal) => signal.id === "sensitive-path");
  assert.ok(sensitive?.files.includes("src/auth/session.ts"));
  assert.ok(report.testGaps.some((gap) => gap.includes("src/auth/session.ts")));
  assert.ok(report.checklist.some((item) => item.id === "sensitive-paths"));
});

test("migration and dependency changes accumulate risk", () => {
  const report = analyzeDiff(sample("migration-deps").diff);
  const ids = report.signals.map((signal) => signal.id);
  for (const id of ["db-migration", "dependency-change", "lockfile-churn", "missing-tests"]) {
    assert.ok(ids.includes(id), `expected ${id}`);
  }
  assert.equal(report.tier, "high");
});

test("test-covered change produces no missing-tests signal", () => {
  const report = analyzeDiff(sample("test-covered").diff);
  const ids = report.signals.map((signal) => signal.id);
  assert.ok(!ids.includes("missing-tests"));
  assert.ok(!ids.includes("deleted-tests"));
  assert.equal(report.tier, "low");
});

test("credential is reported without reproducing it", () => {
  const secret = "sk_live_51Hq8mZ2KxVbN7pLrT4wY";
  const input = sample("leaked-key").diff;
  assert.ok(input.includes(secret), "fixture should contain the fake secret");
  const report = analyzeDiff(input);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes(secret), false, "the report must not echo the credential");
  assert.ok(serialized.includes("sk_") === false);
  assert.ok(report.signals.some((signal) => signal.id === "secret-exposure"));
  assert.equal(report.tier, "critical");
});

test("infra and pipeline changes are called out", () => {
  const report = analyzeDiff(sample("infra-deploy").diff);
  const ids = report.signals.map((signal) => signal.id);
  assert.ok(ids.includes("infra-config"));
  assert.ok(ids.includes("deploy-pipeline"));
  assert.ok(ids.includes("missing-tests"));
});

test("empty input throws a typed analysis error", () => {
  assert.throws(() => analyzeDiff("not a diff"), /No file changes/);
});

test("every fixture produces a report with a stable tier", () => {
  for (const fixture of SAMPLES) {
    const report = analyzeDiff(fixture.diff);
    assert.ok(fixture.expectedTiers.includes(report.tier), `${fixture.id}: ${report.tier}`);
    assert.ok(report.checklist.length >= 1);
  }
});

test("analyze route rejects a non-diff payload", async () => {
  const response = await analyzeRoute(jsonRequest("just some text", { "x-forwarded-for": "10.0.0.1" }));
  assert.equal(response.status, 422);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "not_a_diff");
});

test("analyze route rejects an empty diff", async () => {
  const response = await analyzeRoute(jsonRequest("", { "x-forwarded-for": "10.0.0.2" }));
  assert.equal(response.status, 422);
});

test("analyze route accepts a real diff", async () => {
  const response = await analyzeRoute(
    jsonRequest(sample("auth-session").diff, { "x-forwarded-for": "10.0.0.3" }),
  );
  assert.equal(response.status, 200);
  const body = (await response.json()) as { report: { tier: string; files: unknown[] } };
  assert.equal(body.report.tier, "moderate");
  assert.equal(body.report.files.length, 2);
});

test("analyze route refuses oversized payloads", async () => {
  const huge = "x".repeat(400_001);
  const response = await analyzeRoute(jsonRequest(huge, { "x-forwarded-for": "10.0.0.4" }));
  assert.equal(response.status, 413);
});

test("review route degrades cleanly when no key is configured", async () => {
  if (process.env.OPENAI_API_KEY?.trim()) return;
  const response = await reviewRoute(
    jsonRequest(sample("test-covered").diff, { "x-forwarded-for": "10.0.0.5" }),
  );
  assert.equal(response.status, 503);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "ai_not_configured");
});
