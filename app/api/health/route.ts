import { aiConfigured, aiModelName } from "../../../lib/ai";
import { ENGINE_VERSION } from "../../../lib/analyze";
import { jsonOk } from "../../../lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const configured = aiConfigured();
  return jsonOk({
    engine: ENGINE_VERSION,
    aiConfigured: configured,
    aiModel: configured ? aiModelName() : null,
    limits: {
      maxDiffChars: 300000,
      aiMaxDiffChars: Number(process.env.JARVIS_AI_MAX_DIFF_CHARS) || 12000,
    },
  });
}
