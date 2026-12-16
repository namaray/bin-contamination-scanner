import "server-only";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export class GeminiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

type Part =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

export type Task = "vision" | "text";

interface GenerateOptions {
  /** "vision" (box detection) or "text" (rules); picks the model chain. Default "text". */
  task?: Task;
  parts: Part[];
  /** Standard JSON Schema for the response. */
  schema: object;
  system?: string;
  /** Overrides GEMINI_THINKING for this call ("low" | "high"). */
  thinkingLevel?: string;
  /** Per-attempt timeout (default 60s). */
  timeoutMs?: number;
  /** Total time budget across retries and fallback (default 110s). */
  deadlineMs?: number;
}

export interface GenerateResult<T> {
  data: T;
  model: string;
  ms: number;
}

const list = (v: string | undefined, dflt: string) =>
  (v || dflt).split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Model chains, tried in order. On the free tier each model has its own small
 * daily quota (~20 requests), so a longer chain means more scans per day.
 */
function models(task: Task): string[] {
  const chain =
    task === "vision"
      ? [
          ...list(process.env.GEMINI_MODEL, "gemini-4-hydrogen"),
          ...list(process.env.GEMINI_VISION_FALLBACKS, "gemini-3.8-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"),
        ]
      : list(process.env.GEMINI_TEXT_MODELS, "gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite");
  return [...new Set(chain)];
}

/**
 * Models whose free-tier daily quota is used up, and when to try them again.
 * Skipping them avoids burning a minute on retries that cannot succeed.
 */
const exhausted = new Map<string, number>();

function dailyQuotaReset(message: string): number | null {
  if (!/per day/i.test(message)) return null;
  const m = message.match(/retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/);
  const secs = m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 3600;
  return Date.now() + Math.max(secs, 60) * 1000;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callOnce<T>(model: string, opts: GenerateOptions, key: string): Promise<T> {
  const thinking = opts.thinkingLevel ?? process.env.GEMINI_THINKING;
  const body = {
    ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
    contents: [{ role: "user", parts: opts.parts }],
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: opts.schema,
      ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
    },
  };

  const res = await fetch(`${BASE}/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message ?? `HTTP ${res.status}`;
    throw new GeminiError(msg, res.status);
  }

  const parts: { text?: string; thought?: boolean }[] = json?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join("");
  if (!text) {
    const reason = json?.candidates?.[0]?.finishReason ?? json?.promptFeedback?.blockReason ?? "empty";
    throw new GeminiError(`Model returned no output (${reason})`, 502);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiError("Model returned invalid JSON", 502);
  }
}

/**
 * Calls Gemini with structured JSON output. Retries the first model once when
 * it is busy, then walks down the model chain, all inside one deadline.
 */
export async function generateJson<T>(opts: GenerateOptions): Promise<GenerateResult<T>> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("GEMINI_API_KEY is not set in .env.local", 500);

  const started = Date.now();
  const deadline = started + (opts.deadlineMs ?? 110_000);
  const chain = models(opts.task ?? "text");
  const available = chain.filter((m) => (exhausted.get(m) ?? 0) < Date.now());
  if (available.length === 0) throw quotaError(chain);
  const plan = available.flatMap((m, idx) => (idx === 0 ? [m, m] : [m]));
  let lastErr: unknown = new GeminiError("The model didn't answer in time.", 504);

  for (let i = 0; i < plan.length; i++) {
    const model = plan[i];
    const remaining = deadline - Date.now();
    if (remaining < 5_000) break;
    const t0 = Date.now();
    try {
      const data = await callOnce<T>(model, { ...opts, timeoutMs: Math.min(remaining, opts.timeoutMs ?? 60_000) }, key);
      console.log(`[gemini] ${model} ok in ${Date.now() - t0}ms`);
      return { data, model, ms: Date.now() - started };
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      const status = err instanceof GeminiError ? err.status : timedOut ? 504 : 0;
      console.warn(`[gemini] ${model} failed (${status || (err as Error).message}) after ${Date.now() - t0}ms`);
      if (!RETRYABLE.has(status)) throw err;
      lastErr = timedOut ? new GeminiError("The model didn't answer in time.", 504) : err;
      const reset = status === 429 ? dailyQuotaReset((err as Error).message) : null;
      if (reset) {
        exhausted.set(model, reset);
        console.warn(`[gemini] ${model} daily quota used up; skipping it until ${new Date(reset).toLocaleTimeString()}`);
        while (plan[i + 1] === model) i++;
        lastErr = chain.every((m) => (exhausted.get(m) ?? 0) > Date.now()) ? quotaError(chain) : err;
        continue;
      }
      if (plan[i + 1] === model) await sleep(1_500);
    }
  }
  throw lastErr;
}

function quotaError(chain: string[]) {
  const reset = Math.min(...chain.map((m) => exhausted.get(m) ?? Date.now()));
  const hours = Math.max(1, Math.round((reset - Date.now()) / 3_600_000));
  return new GeminiError(
    `The free Gemini quota is used up for today on every model (${chain.join(", ")}). It resets in about ${hours}h, or enable billing in Google AI Studio.`,
    429,
  );
}

export function errorResponse(err: unknown) {
  const status = err instanceof GeminiError ? err.status : 500;
  const message = err instanceof Error ? err.message : "Unknown error";
  console.error("[gemini]", status, message.slice(0, 300));
  let friendly = message;
  if (status === 503 || (status === 429 && !message.startsWith("The free Gemini quota"))) {
    friendly = "The model is busy right now. Try again in a moment.";
  }
  return Response.json({ error: friendly }, { status: status >= 400 && status < 600 ? status : 500 });
}
