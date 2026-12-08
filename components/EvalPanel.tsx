"use client";

import { useEffect, useState } from "react";
import type { RiskTier } from "../lib/types";

interface FixtureRow {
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

interface EvaluationResult {
  engine: string;
  fixtures: number;
  passed: number;
  tierAccuracy: number;
  signalRecall: number;
  falsePositiveSignals: number;
  rows: FixtureRow[];
  method: string;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export default function EvalPanel() {
  const [data, setData] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/eval")
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok) {
          setError(body?.error?.message ?? `Evaluation failed (${response.status}).`);
          return;
        }
        setData(body as EvaluationResult);
      })
      .catch(() => {
        if (!cancelled) setError("Could not reach the evaluation endpoint.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div className="notice notice-error wide">
        <strong>Evaluation unavailable</strong>
        <p>{error}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card eval-loading">
        <div className="skeleton-line w-40" />
        <div className="skeleton-line w-70" />
        <div className="skeleton-line w-60" />
      </div>
    );
  }

  return (
    <div className="eval">
      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">Regression harness</p>
            <h1 className="eval-title">Does the engine still fire?</h1>
          </div>
          <span className={`pill ${data.passed === data.fixtures ? "pill-live" : "pill-off"}`}>
            {data.passed}/{data.fixtures} fixtures pass
          </span>
        </div>
        <p className="muted narrow">
          Six authored diffs, each declaring the risk tiers it may land in, the
          signals that must fire, and the signals that must not. This measures rule
          regressions, not review quality.
        </p>

        <div className="metric-grid">
          <div className="metric">
            <span className="metric-value">{percent(data.tierAccuracy)}</span>
            <span className="metric-label">fixtures fully passing</span>
          </div>
          <div className="metric">
            <span className="metric-value">{percent(data.signalRecall)}</span>
            <span className="metric-label">expected-signal recall</span>
          </div>
          <div className="metric">
            <span className="metric-value">{data.falsePositiveSignals}</span>
            <span className="metric-label">forbidden signals fired</span>
          </div>
          <div className="metric">
            <span className="metric-value">{data.fixtures}</span>
            <span className="metric-label">fixtures</span>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">Case by case</p>
            <h2>Fixtures</h2>
          </div>
          <span className="muted small">{data.engine}</span>
        </div>
        <div className="table-wrap">
          <table className="file-table eval-table">
            <thead>
              <tr>
                <th>Case</th>
                <th>Expected tier</th>
                <th>Actual</th>
                <th className="num">Score</th>
                <th>Signals</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Case">
                    <strong>{row.name}</strong>
                    <div className="muted small">{row.id}</div>
                  </td>
                  <td className="muted" data-label="Expected">
                    {row.expectedTiers.join(" / ")}
                  </td>
                  <td data-label="Actual">{row.actualTier ?? "—"}</td>
                  <td className="num" data-label="Score">
                    {row.score}
                  </td>
                  <td data-label="Signals">
                    {row.expectedSignals.length === 0 ? (
                      <span className="muted small">none required</span>
                    ) : (
                      <span className="flag-row">
                        {row.expectedSignals.map((signal) => (
                          <span
                            className={`flag ${
                              row.missingSignals.includes(signal) ? "flag-bad" : "flag-good"
                            }`}
                            key={signal}
                          >
                            {signal}
                          </span>
                        ))}
                      </span>
                    )}
                    {row.notes.length > 0 && (
                      <ul className="row-notes">
                        {row.notes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td data-label="Result">
                    <span className={row.passed ? "pass" : "fail"}>
                      {row.passed ? "pass" : "fail"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Method and its limits</h2>
        <p className="muted">{data.method}</p>
        <ul className="plain-list">
          <li>Fixtures are hand-written, so they share the author's blind spots.</li>
          <li>Passing fixtures do not prove the risk weights are calibrated.</li>
          <li>
            The same set runs in <code>npm test</code>, so a rule change that stops
            firing fails the build rather than silently weakening reports.
          </li>
        </ul>
      </section>
    </div>
  );
}
