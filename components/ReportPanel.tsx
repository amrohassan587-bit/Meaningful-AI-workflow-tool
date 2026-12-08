"use client";

import { useMemo, useState } from "react";
import type { AnalysisReport, FileFlag, RiskTier } from "../lib/types";

const TIER_COLOR: Record<RiskTier, string> = {
  low: "#6ee7a8",
  moderate: "#f5c76b",
  high: "#ff9f6b",
  critical: "#ff7d8a",
};

const FLAG_LABEL: Record<FileFlag, string> = {
  test: "test",
  lockfile: "lockfile",
  dependency: "deps",
  migration: "migration",
  infra: "infra",
  deploy: "deploy",
  sensitive: "auth",
};

const CATEGORY_LABEL: Record<string, string> = {
  scope: "Scope",
  security: "Security",
  ops: "Operations",
  quality: "Quality",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function ReportPanel({ report }: { report: AnalysisReport }) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const tierColor = TIER_COLOR[report.tier];
  const doneCount = report.checklist.filter((item) => checked[item.id]).length;

  const grouped = useMemo(() => {
    const order: Record<string, number> = { must: 0, should: 1, nice: 2 };
    return [...report.checklist].sort((a, b) => order[a.group] - order[b.group]);
  }, [report.checklist]);

  return (
    <div className="report">
      <section className="card report-head">
        <div className="score-ring" style={{ "--score": report.score, "--ring": tierColor } as React.CSSProperties}>
          <div>
            <span className="score-value">{report.score}</span>
            <span className="score-label">risk / 100</span>
          </div>
        </div>
        <div className="report-head-text">
          <div className="report-title-row">
            <span className="tier-badge" style={{ color: tierColor, borderColor: tierColor }}>
              {report.tier} risk
            </span>
            <span className="muted small">{report.engine}</span>
          </div>
          <h1>{report.headline}</h1>
          <p className="muted">
            Score is a review-ordering aid, not a probability. It sums explainable
            signals so a reviewer knows where to start.
          </p>
        </div>
      </section>

      <section className="stat-grid">
        <div className="stat">
          <span className="stat-value">{report.stats.filesChanged}</span>
          <span className="stat-label">files</span>
        </div>
        <div className="stat">
          <span className="stat-value">{report.stats.codeFiles}</span>
          <span className="stat-label">source files</span>
        </div>
        <div className="stat">
          <span className="stat-value">
            {report.stats.testFiles}
          </span>
          <span className="stat-label">test files</span>
        </div>
        <div className="stat">
          <span className="stat-value">
            <span className="add">+{report.stats.additions}</span>
            <span className="del">−{report.stats.deletions}</span>
          </span>
          <span className="stat-label">lines</span>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">Why this score</p>
            <h2>Risk signals</h2>
          </div>
          <span className="muted small">{report.signals.length} fired</span>
        </div>

        {report.signals.length === 0 ? (
          <p className="empty-line">
            Nothing in the rules fired. That is a statement about this diff's shape,
            not a guarantee about its behaviour.
          </p>
        ) : (
          <ul className="signal-list">
            {report.signals.map((signal) => (
              <li className="signal" key={signal.id}>
                <div className="signal-top">
                  <span className={`cat cat-${signal.category}`}>
                    {CATEGORY_LABEL[signal.category] ?? signal.category}
                  </span>
                  <span className="signal-label">{signal.label}</span>
                  <span className="signal-weight">+{signal.weight}</span>
                </div>
                <p className="signal-detail">{signal.detail}</p>
                {signal.files.length > 0 && (
                  <div className="file-chips">
                    {signal.files.slice(0, 6).map((file) => (
                      <code key={file}>{file}</code>
                    ))}
                    {signal.files.length > 6 && (
                      <span className="muted small">+{signal.files.length - 6} more</span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">Generated from the signals</p>
            <h2>Review checklist</h2>
          </div>
          <span className="muted small">
            {doneCount}/{grouped.length} done
          </span>
        </div>
        <ul className="checklist">
          {grouped.map((item) => (
            <li key={item.id} className={`check-item ${checked[item.id] ? "check-done" : ""}`}>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(checked[item.id])}
                  onChange={(event) =>
                    setChecked((current) => ({ ...current, [item.id]: event.target.checked }))
                  }
                />
                <span className="check-body">
                  <span className={`check-group check-${item.group}`}>{item.group}</span>
                  <span className="check-text">{item.text}</span>
                  <span className="check-why">{item.why}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">Heuristic, not coverage data</p>
            <h2>Test gaps</h2>
          </div>
        </div>
        {report.testGaps.length === 0 ? (
          <p className="empty-line">
            No obvious gap: source changes either came with matching tests or touched
            no production code.
          </p>
        ) : (
          <ul className="gap-list">
            {report.testGaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <p className="eyebrow">What changed</p>
            <h2>Files</h2>
          </div>
          <span className="muted small">{formatBytes(report.meta.diffBytes)} diff</span>
        </div>
        <div className="table-wrap">
          <table className="file-table">
            <thead>
              <tr>
                <th>File</th>
                <th>Status</th>
                <th className="num">+</th>
                <th className="num">−</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {report.files.map((file) => (
                <tr key={`${file.path}-${file.status}`}>
                  <td data-label="File">
                    <code className="path">{file.path}</code>
                    {file.oldPath && <span className="muted small"> ← {file.oldPath}</span>}
                  </td>
                  <td data-label="Status">
                    <span className={`status status-${file.status}`}>{file.status}</span>
                  </td>
                  <td className="num add" data-label="Added">
                    {file.additions}
                  </td>
                  <td className="num del" data-label="Deleted">
                    {file.deletions}
                  </td>
                  <td data-label="Flags">
                    <span className="flag-row">
                      {file.flags.map((flag) => (
                        <span className={`flag flag-${flag}`} key={flag}>
                          {FLAG_LABEL[flag]}
                        </span>
                      ))}
                      {file.flags.length === 0 && <span className="muted small">—</span>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.meta.parseWarnings.length > 0 && (
          <ul className="warn-list">
            {report.meta.parseWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="limits">
        <div className="limit">
          <h3>What the engine sees</h3>
          <p>
            Paths, hunk line counts and added-line patterns. Enough to rank blast
            radius, spot missing tests and catch common risky constructs.
          </p>
        </div>
        <div className="limit">
          <h3>What it cannot see</h3>
          <p>
            Intent, runtime behaviour, code that was deleted upstream, or whether the
            design is right. It never reads the whole repository.
          </p>
        </div>
        <div className="limit">
          <h3>What it is for</h3>
          <p>
            Ordering a review: where to read first, what to ask, which tests are
            missing. A human still reads the diff and owns the decision.
          </p>
        </div>
      </section>
    </div>
  );
}
