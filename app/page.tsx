"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import AiPanel from "../components/AiPanel";
import EvalPanel from "../components/EvalPanel";
import ReportPanel from "../components/ReportPanel";
import { SAMPLES } from "../lib/samples";
import type { AnalysisReport } from "../lib/types";

interface Health {
  engine: string;
  aiConfigured: boolean;
  aiModel: string | null;
  limits: { maxDiffChars: number; aiMaxDiffChars: number };
}

interface ErrorPayload {
  error?: { code?: string; message?: string };
}

const FIRST_SAMPLE = SAMPLES[0];

export default function Home() {
  const [tab, setTab] = useState<"review" | "eval">("review");
  const [diff, setDiff] = useState(FIRST_SAMPLE.diff);
  const [sampleId, setSampleId] = useState(FIRST_SAMPLE.id);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const bootstrapped = useRef(false);

  const analyze = useCallback(async (value: string) => {
    if (!value.trim()) {
      setError("Paste a diff first — `git diff main...` works well.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff: value }),
      });
      const data = (await response.json().catch(() => null)) as
        | ({ report: AnalysisReport } & ErrorPayload)
        | null;
      if (!response.ok || !data?.report) {
        setReport(null);
        setError(data?.error?.message ?? `Analysis failed (${response.status}).`);
        return;
      }
      setReport(data.report);
    } catch {
      setError("Could not reach the analysis API. Is the server running?");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json())
      .then((data: Health) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void analyze(FIRST_SAMPLE.diff);
  }, [analyze]);

  function loadSample(id: string) {
    const sample = SAMPLES.find((item) => item.id === id);
    if (!sample) return;
    setSampleId(id);
    setDiff(sample.diff);
    setError(null);
    void analyze(sample.diff);
  }

  function clearAll() {
    setDiff("");
    setReport(null);
    setError(null);
    setSampleId("");
  }

  function onEditorKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void analyze(diff);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="34" height="34">
              <circle cx="20" cy="20" r="17" fill="none" stroke="#6ee7d7" strokeWidth="1.6" strokeDasharray="5 4" opacity="0.8" />
              <path d="M23 11v12.5c0 3.6-2.4 5.8-6.2 5.8-3 0-5.2-1.4-6.2-3.9" fill="none" stroke="#e8ecf6" strokeWidth="2.8" strokeLinecap="round" />
            </svg>
          </span>
          <span className="brand-text">
            <strong>JARVIS</strong>
            <span>PR review intelligence</span>
          </span>
        </div>

        <nav className="tabs" aria-label="Views">
          <button
            type="button"
            className={tab === "review" ? "tab tab-active" : "tab"}
            onClick={() => setTab("review")}
          >
            Review
          </button>
          <button
            type="button"
            className={tab === "eval" ? "tab tab-active" : "tab"}
            onClick={() => setTab("eval")}
          >
            Evaluation
          </button>
        </nav>

        <div className="status-group">
          <span className="status-dot" aria-hidden="true" />
          <span className="status-text">
            {health ? health.engine : "connecting…"}
          </span>
          <span className={`pill ${health?.aiConfigured ? "pill-live" : "pill-off"}`}>
            {health?.aiConfigured ? `AI · ${health.aiModel ?? "ready"}` : "AI off"}
          </span>
        </div>
      </header>

      {tab === "review" ? (
        <div className="workspace">
          <section className="input-column">
            <div className="card input-card">
              <div className="card-head">
                <div>
                  <p className="eyebrow">Step 1</p>
                  <h2>Paste a diff</h2>
                </div>
                <span className="muted small">stays in memory</span>
              </div>

              <label className="field-label" htmlFor="sample">
                Or start from a fixture
              </label>
              <div className="sample-row">
                <select
                  id="sample"
                  className="select"
                  value={sampleId}
                  onChange={(event) => loadSample(event.target.value)}
                >
                  <option value="" disabled>
                    Choose a sample…
                  </option>
                  {SAMPLES.map((sample) => (
                    <option value={sample.id} key={sample.id}>
                      {sample.name} — {sample.hint}
                    </option>
                  ))}
                </select>
              </div>

              <label className="field-label" htmlFor="diff">
                Unified or git diff
              </label>
              <textarea
                id="diff"
                className="diff-input"
                value={diff}
                spellCheck={false}
                wrap="off"
                placeholder={`diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,4 +1,5 @@\n ...`}
                onChange={(event) => {
                  setDiff(event.target.value);
                  setSampleId("");
                }}
                onKeyDown={onEditorKeyDown}
              />

              <div className="input-meta">
                <span>{diff.length.toLocaleString("en-US")} chars</span>
                <span>⌘/Ctrl + Enter to run</span>
              </div>

              <div className="input-actions">
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => void analyze(diff)}
                  disabled={loading}
                >
                  {loading ? "Analyzing…" : "Analyze diff"}
                </button>
                <button className="btn btn-ghost" type="button" onClick={clearAll}>
                  Clear
                </button>
              </div>
            </div>

            <div className="card mini-card">
              <p className="eyebrow">Pipeline</p>
              <ol className="pipeline">
                <li>
                  <span>1</span> Parse hunks and classify files
                </li>
                <li>
                  <span>2</span> Score explainable risk signals
                </li>
                <li>
                  <span>3</span> Derive checklist and test gaps
                </li>
                <li>
                  <span>4</span> Optional AI summary
                </li>
                <li>
                  <span>5</span> Human reads the diff
                </li>
              </ol>
            </div>
          </section>

          <section className="output-column" aria-live="polite">
            {error && (
              <div className="notice notice-error" role="alert">
                <strong>Could not analyze that</strong>
                <p>{error}</p>
              </div>
            )}

            {loading && !report && (
              <div className="card loading-card">
                <div className="loading-orb" aria-hidden="true" />
                <p>Parsing hunks, classifying files, scoring signals…</p>
              </div>
            )}

            {!loading && !report && !error && (
              <div className="card empty-card">
                <p className="eyebrow">Waiting for input</p>
                <h1>Paste a diff to get a review plan.</h1>
                <p className="muted">
                  Jarvis ranks what changed, explains every point it adds, and tells
                  you which tests are missing. Start with a fixture on the left.
                </p>
              </div>
            )}

            {report && (
              <>
                <ReportPanel report={report} />
                <AiPanel
                  diff={diff}
                  report={report}
                  configured={Boolean(health?.aiConfigured)}
                  model={health?.aiModel ?? null}
                />
              </>
            )}
          </section>
        </div>
      ) : (
        <EvalPanel />
      )}

      <footer className="footer">
        <span>
          Jarvis is a review aid. It does not approve merges, certify security or
          replace tests.
        </span>
        {health && (
          <span className="muted small">
            diff limit {Math.round(health.limits.maxDiffChars / 1000)}k chars · AI sees{" "}
            {health.limits.aiMaxDiffChars.toLocaleString("en-US")} chars · no diff stored
          </span>
        )}
      </footer>
    </main>
  );
}
