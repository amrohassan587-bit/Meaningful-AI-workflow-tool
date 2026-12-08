"use client";

import { useEffect, useState } from "react";
import type { AiReview, AnalysisReport } from "../lib/types";

interface Props {
  diff: string;
  report: AnalysisReport;
  configured: boolean;
  model: string | null;
}

type AiState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; code?: string; message: string }
  | {
      kind: "done";
      review: AiReview;
      model: string;
      truncated: boolean;
      dropped: number;
    };

interface ReviewResponse {
  review?: AiReview;
  model?: string;
  truncated?: boolean;
  droppedCallouts?: number;
  error?: { code?: string; message?: string };
}

export default function AiPanel({ diff, report, configured, model }: Props) {
  const [state, setState] = useState<AiState>({ kind: "idle" });

  useEffect(() => {
    setState({ kind: "idle" });
  }, [diff]);

  async function run() {
    setState({ kind: "loading" });
    try {
      const response = await fetch("/api/review", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff }),
      });
      const data = (await response.json().catch(() => null)) as ReviewResponse | null;
      if (!response.ok || !data?.review) {
        setState({
          kind: "error",
          code: data?.error?.code,
          message: data?.error?.message ?? `The AI pass failed (${response.status}).`,
        });
        return;
      }
      setState({
        kind: "done",
        review: data.review,
        model: data.model ?? "model",
        truncated: Boolean(data.truncated),
        dropped: data.droppedCallouts ?? 0,
      });
    } catch {
      setState({
        kind: "error",
        message: "Could not reach the review endpoint. The rule report is unaffected.",
      });
    }
  }

  return (
    <section className="card ai-card">
      <div className="card-head">
        <div>
          <p className="eyebrow">Optional AI layer</p>
          <h2>Reviewer briefing</h2>
        </div>
        <span className={`pill ${configured ? "pill-live" : "pill-off"}`}>
          {configured ? `Ready · ${model ?? "model"}` : "Off on this server"}
        </span>
      </div>

      <p className="ai-intro">
        If a key is configured, Jarvis asks a model to summarise the diff and draft
        questions. It sees a capped diff and the report above. Its output is filtered
        against the real file list and is never treated as a verdict.
      </p>

      <div className="ai-actions">
        <button
          className="btn btn-primary"
          onClick={run}
          disabled={!configured || state.kind === "loading"}
          type="button"
        >
          {state.kind === "loading" ? "Briefing…" : "Run AI pass"}
        </button>
        <span className="hint">
          {configured
            ? "Up to 5 runs a minute. Nothing is stored."
            : "Set OPENAI_API_KEY on the server to enable."}
        </span>
      </div>

      {state.kind === "error" && (
        <div className="notice notice-error" role="status">
          <strong>{state.code === "ai_not_configured" ? "AI layer is off" : "AI pass failed"}</strong>
          <p>{state.message}</p>
          {state.code === "ai_not_configured" && (
            <pre className="mini-code">OPENAI_API_KEY=…
JARVIS_AI_BASE_URL=https://api.openai.com/v1
JARVIS_AI_MODEL=gpt-4o-mini</pre>
          )}
        </div>
      )}

      {state.kind === "loading" && (
        <div className="ai-skeleton" aria-hidden="true">
          <div className="skeleton-line w-90" />
          <div className="skeleton-line w-70" />
          <div className="skeleton-line w-80" />
        </div>
      )}

      {state.kind === "done" && (
        <div className="ai-result">
          <div className="ai-badges">
            <span className="badge">{state.model}</span>
            <span className="badge">confidence: {state.review.confidence}</span>
            {state.truncated && <span className="badge badge-warn">diff truncated</span>}
            {state.dropped > 0 && (
              <span className="badge badge-warn">
                {state.dropped} invented file reference{state.dropped === 1 ? "" : "s"} removed
              </span>
            )}
          </div>
          <p className="ai-summary">{state.review.summary}</p>

          {state.review.questions.length > 0 && (
            <>
              <h3 className="ai-subhead">Ask the author</h3>
              <ol className="ai-questions">
                {state.review.questions.map((question, index) => (
                  <li key={index}>{question}</li>
                ))}
              </ol>
            </>
          )}

          {state.review.callouts.length > 0 && (
            <>
              <h3 className="ai-subhead">Close reads</h3>
              <ul className="ai-callouts">
                {state.review.callouts.map((callout, index) => (
                  <li key={index}>
                    <code>{callout.file}</code>
                    <span>{callout.note}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          <p className="disclaimer">
            Model output, not review. Check every claim against the diff.
          </p>
        </div>
      )}

      <div className="handoff">
        <div>
          <h3 className="ai-subhead">AI helps with</h3>
          <ul className="plain-list">
            {report.aiHandoff.goodFor.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="ai-subhead">AI cannot do</h3>
          <ul className="plain-list plain-list-muted">
            {report.aiHandoff.notFor.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
