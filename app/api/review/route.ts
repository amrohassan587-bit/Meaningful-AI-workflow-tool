import { aiConfigured, runAiReview } from "../../../lib/ai";
import { AnalysisError, analyzeDiff } from "../../../lib/analyze";
import { jsonError, jsonOk, readDiffRequest } from "../../../lib/http";
import { clientKey, rateLimit } from "../../../lib/rate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const limit = rateLimit(`review:${clientKey(request)}`, 5, 60_000);
  if (!limit.ok) {
    return jsonError(
      429,
      "rate_limited",
      `The AI pass is limited to 5 runs a minute. Try again in ${limit.retryAfter}s; the rule report is still available.`,
      { "Retry-After": String(limit.retryAfter) },
    );
  }

  if (!aiConfigured()) {
    return jsonError(
      503,
      "ai_not_configured",
      "The AI layer is off on this server. Everything except the summary works without it.",
    );
  }

  const body = await readDiffRequest(request);
  if (!body.ok) return body.response;

  // The server re-analyzes rather than trusting a client-supplied report.
  let report;
  try {
    report = analyzeDiff(body.diff);
  } catch (error) {
    if (error instanceof AnalysisError) {
      return jsonError(error.status, error.code, error.message);
    }
    return jsonError(500, "analysis_failed", "The analyser failed before the model was called.");
  }

  const result = await runAiReview(body.diff, report);
  if (!result.ok) {
    return jsonError(result.status, result.code, result.message);
  }

  return jsonOk({
    review: result.review,
    model: result.model,
    truncated: result.truncated,
    droppedCallouts: result.droppedCallouts,
  });
}
