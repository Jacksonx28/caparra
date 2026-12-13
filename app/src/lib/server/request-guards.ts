export class RequestError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

/** Public demo defence in depth. Deploy an edge/distributed limit as well. */
const buckets = new Map<string, { count: number; until: number }>();
export function guardDemoRequest(request: Request, action: "issue" | "register") {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new RequestError("This request must come from the Caparra site.", 403);
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
  // Trust the platform header only on Vercel; arbitrary forwarded headers
  // are neither an identity nor an authentication mechanism.
  const client = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ?? "shared" : "shared";
  const limits: [string, number][] = action === "issue"
    ? [[`issue:${client}`, 5], ["issue:global", 20]] : [[`register:${client}`, 30], ["register:global", 120]];
  for (const [key, limit] of limits) {
    const bucket = buckets.get(key);
    if (bucket && bucket.count >= limit) throw new RequestError("Too many requests. Please wait a minute and try again.", 429);
  }
  for (const [key] of limits) {
    const bucket = buckets.get(key) ?? { count: 0, until: now + 60_000 };
    bucket.count += 1;
    buckets.set(key, bucket);
  }
}

export async function readObject(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new RequestError("Send a JSON request.");
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("A request body is required.");
  let text = "";
  let size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4096) { await reader.cancel(); throw new RequestError("The request is too large.", 413); }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new RequestError("The JSON request is invalid."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RequestError("Send a JSON object.");
  return body as Record<string, unknown>;
}

export function requestFailure(error: unknown, fallback: string) {
  return Response.json({ error: error instanceof RequestError ? error.message : fallback }, {
    status: error instanceof RequestError ? error.status : 503, headers: { "Cache-Control": "no-store" },
  });
}
