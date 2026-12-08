import assert from "node:assert/strict";
import { test } from "node:test";

import { runEvaluation } from "../lib/eval";

test("every fixture passes its declared expectations", () => {
  const result = runEvaluation();
  for (const row of result.rows) {
    assert.deepEqual(
      row.notes,
      [],
      `${row.id} failed: ${row.notes.join(" ")}${row.error ? ` (${row.error})` : ""}`,
    );
    assert.equal(row.passed, true, row.id);
  }
  assert.equal(result.passed, result.fixtures);
  assert.equal(result.signalRecall, 1);
  assert.equal(result.falsePositiveSignals, 0);
});
