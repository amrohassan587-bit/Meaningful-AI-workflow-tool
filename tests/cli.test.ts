import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

import { analyzeDiff } from "../lib/analyze";
import { formatReport, shouldFail } from "../lib/cli";
import { findSample } from "../lib/samples";

function sampleDiff(id: string): string {
  const found = findSample(id);
  assert.ok(found, `missing fixture ${id}`);
  return found.diff;
}

test("the gate fails only at or above its threshold", () => {
  const report = analyzeDiff(sampleDiff("auth-session"));
  assert.equal(report.tier, "moderate");

  assert.equal(shouldFail(report, "low"), true);
  assert.equal(shouldFail(report, "moderate"), true);
  assert.equal(shouldFail(report, "high"), false);
  assert.equal(shouldFail(report, "critical"), false);
});

test("the text report names the tier, headline and signals", () => {
  const report = analyzeDiff(sampleDiff("auth-session"));
  const text = formatReport(report, { failOn: "critical", source: "stdin" });

  assert.match(text, /MODERATE \d+\/100/);
  assert.ok(text.includes(report.headline));
  assert.ok(text.includes("passes the gate"));
  for (const signal of report.signals) {
    assert.ok(text.includes(signal.label), `report should list ${signal.label}`);
  }
});

test("the command exits 0 above the gate and 1 at it", () => {
  const diff = sampleDiff("auth-session");
  const run = (args: string[]) =>
    spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/jarvis.ts", ...args],
      { input: diff, encoding: "utf8", timeout: 60_000 },
    );

  const passing = run(["--fail-on", "critical"]);
  assert.equal(passing.status, 0, passing.stderr);
  assert.match(passing.stdout, /MODERATE/);

  const failing = run(["--fail-on", "moderate"]);
  assert.equal(failing.status, 1, failing.stderr);
  assert.match(failing.stdout, /fails the gate/);

  const empty = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/jarvis.ts"],
    { input: "", encoding: "utf8", timeout: 60_000 },
  );
  assert.equal(empty.status, 2, "empty input is a usage error");
});
