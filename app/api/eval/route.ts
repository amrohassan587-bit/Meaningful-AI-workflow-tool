import { runEvaluation } from "../../../lib/eval";
import { jsonError, jsonOk } from "../../../lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    return jsonOk(runEvaluation());
  } catch {
    return jsonError(500, "eval_failed", "The evaluation harness could not run.");
  }
}
