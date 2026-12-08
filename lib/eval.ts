import { analyzeDiff } from "./analyze";
import { SAMPLES } from "./samples";
import type { RiskTier } from "./types";

export interface FixtureRow {
  id: string;
  name: string;
  expectedTiers: RiskTier[];
  actualTier: RiskTier | null;
  score: number;
  expectedSignals: string[];
  missingSignals: string[];
  unexpectedSignals: string[];
  notes: string[];
  passed: boolean;
  error?: string;
}

export interface EvaluationResult {
  engine: string;
  fixtures: number;
  passed: number;
  tierAccuracy: number;
  signalRecall: number;
  falsePositiveSignals: number;
  rows: FixtureRow[];
  method: string;
}

/**
 * Runs the deterministic engine over the authored fixtures. This is a
 * regression harness for the rules, not a measure of review quality.
 */
export function runEvaluation(): EvaluationResult {
  const rows: FixtureRow[] = SAMPLES.map((sample) => {
    try {
      const report = analyzeDiff(sample.diff);
      const found = new Set(report.signals.map((signal) => signal.id));
      const missing = sample.expectedSignals.filter((id) => !found.has(id));
      const unexpected = sample.forbiddenSignals.filter((id) => found.has(id));
      const tierOk = sample.expectedTiers.includes(report.tier);
      const notes: string[] = [];
      if (!tierOk) {
        notes.push(`Expected ${sample.expectedTiers.join(" or ")}, got ${report.tier}.`);
      }
      if (missing.length) notes.push(`Missing signal: ${missing.join(", ")}.`);
      if (unexpected.length) notes.push(`False positive: ${unexpected.join(", ")}.`);

      return {
        id: sample.id,
        name: sample.name,
        expectedTiers: sample.expectedTiers,
        actualTier: report.tier,
        score: report.score,
        expectedSignals: sample.expectedSignals,
        missingSignals: missing,
        unexpectedSignals: unexpected,
        notes,
        passed: tierOk && missing.length === 0 && unexpected.length === 0,
      };
    } catch (error) {
      return {
        id: sample.id,
        name: sample.name,
        expectedTiers: sample.expectedTiers,
        actualTier: null,
        score: 0,
        expectedSignals: sample.expectedSignals,
        missingSignals: sample.expectedSignals,
        unexpectedSignals: [],
        notes: ["Analysis threw before producing a report."],
        passed: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  });

  const totalExpected = rows.reduce((sum, row) => sum + row.expectedSignals.length, 0);
  const totalFound = rows.reduce(
    (sum, row) => sum + (row.expectedSignals.length - row.missingSignals.length),
    0,
  );
  const falsePositiveSignals = rows.reduce(
    (sum, row) => sum + row.unexpectedSignals.length,
    0,
  );
  const passed = rows.filter((row) => row.passed).length;

  return {
    engine: "jarvis-rules/1.0",
    fixtures: rows.length,
    passed,
    tierAccuracy: rows.length ? passed / rows.length : 0,
    signalRecall: totalExpected ? totalFound / totalExpected : 1,
    falsePositiveSignals,
    rows,
    method:
      "Six authored diffs. Each fixture declares acceptable risk tiers and the signals that must fire, plus signals that must not. A fixture passes only when the tier matches and every expected signal fires with no forbidden one. This catches rule regressions; it does not measure whether the review advice is good.",
  };
}
