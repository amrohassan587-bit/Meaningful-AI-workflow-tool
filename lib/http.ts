export const MAX_DIFF_CHARS = 300_000;
export const MAX_BODY_CHARS = 400_000;

const NO_STORE = { "Cache-Control": "no-store" };

export function jsonError(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    { error: { code, message } },
    { status, headers: { ...NO_STORE, ...headers } },
  );
}

export function jsonOk(data: unknown): Response {
  return Response.json(data, { headers: NO_STORE });
}

export type DiffBodyResult =
  | { ok: true; diff: string }
  | { ok: false; response: Response };

export async function readDiffRequest(request: Request): Promise<DiffBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType && !contentType.toLowerCase().includes("json")) {
    return {
      ok: false,
      response: jsonError(415, "unsupported_media_type", "Send a JSON body: { \"diff\": string }."),
    };
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return {
      ok: false,
      response: jsonError(400, "unreadable_body", "The request body could not be read."),
    };
  }

  if (text.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      response: jsonError(
        413,
        "payload_too_large",
        `The body is too large. Jarvis accepts diffs up to ${MAX_DIFF_CHARS.toLocaleString("en-US")} characters.`,
      ),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text || "{}");
  } catch {
    return {
      ok: false,
      response: jsonError(400, "invalid_json", "The request body is not valid JSON."),
    };
  }

  const diff = (parsed as { diff?: unknown } | null)?.diff;
  if (typeof diff !== "string" || !diff.trim()) {
    return {
      ok: false,
      response: jsonError(422, "empty_diff", "Provide a non-empty `diff` string."),
    };
  }
  if (diff.length > MAX_DIFF_CHARS) {
    return {
      ok: false,
      response: jsonError(
        413,
        "diff_too_large",
        `That diff is ${diff.length.toLocaleString("en-US")} characters; the limit is ${MAX_DIFF_CHARS.toLocaleString("en-US")}. Split it by commit or directory.`,
      ),
    };
  }

  const looksLikeDiff =
    /^diff --git /m.test(diff) || /^--- a\//m.test(diff) || /^\+\+\+ b\//m.test(diff);
  const hasStructure =
    /^@@ /m.test(diff) ||
    /^(?:rename from|new file mode|deleted file mode|Binary files)/m.test(diff);

  if (!looksLikeDiff) {
    return {
      ok: false,
      response: jsonError(
        422,
        "not_a_diff",
        "This does not look like a git diff. Use `git diff`, `git diff main...`, or a GitHub .diff URL.",
      ),
    };
  }
  if (!hasStructure) {
    return {
      ok: false,
      response: jsonError(
        422,
        "no_hunks",
        "No hunks were found. A file list or commit message is not enough — include the @@ sections.",
      ),
    };
  }

  return { ok: true, diff };
}
