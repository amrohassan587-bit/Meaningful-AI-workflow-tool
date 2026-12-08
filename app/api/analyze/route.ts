import { AnalysisError, analyzeDiff } from "../../../lib/analyze";
import { jsonError, jsonOk, readDiffRequest } from "../../../lib/http";
import { clientKey, rateLimit } from "../../../lib/rate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const limit = rateLimit(`analyze:${clientKey(request)}`, 30, 60_000);
  if (!limit.ok) {
    return jsonError(
      429,
      "rate_limited",
      `Too many analyses. Try again in ${limit.retryAfter}s.`,
      { "Retry-After": String(limit.retryAfter) },
    );
  }

  const body = await readDiffRequest(request);
  if (!body.ok) return body.response;

  try {
    const report = analyzeDiff(body.diff);
    return jsonOk({ report });
  } catch (error) {
    if (error instanceof AnalysisError) {
      return jsonError(error.status, error.code, error.message);
    }
    return jsonError(
      500,
      "analysis_failed",
      "The analyser hit an unexpected error. The diff was not stored anywhere.",
    );
  }
}
