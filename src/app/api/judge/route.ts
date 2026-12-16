import { PRELOADED } from "@/data/cities";
import { errorResponse } from "@/lib/gemini";
import { judgeGeneric, judgeItems } from "@/lib/judge";
import type { CityRules, DetectedItem } from "@/lib/types";

export const maxDuration = 300;

function isCity(c: unknown): c is CityRules {
  const x = c as CityRules;
  return !!x && typeof x.name === "string" && Array.isArray(x.rules) && Array.isArray(x.bins);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const items: DetectedItem[] = Array.isArray(body?.items) ? body.items.slice(0, 40) : [];

  // Eval baseline: general recycling knowledge, no city rules.
  if (body?.baseline === true) {
    if (items.length === 0) return Response.json({ verdicts: [], model: null, ms: 0 });
    try {
      return Response.json(await judgeGeneric(items));
    } catch (err) {
      return errorResponse(err);
    }
  }
  // Preloaded cities by id; cities the user added are sent in full from the browser.
  const city = PRELOADED.find((c) => c.id === body?.cityId) ?? (isCity(body?.city) ? body.city : null);

  if (!city) return Response.json({ error: "Unknown city." }, { status: 400 });
  if (items.length === 0) return Response.json({ verdicts: [], model: null, ms: 0 });

  try {
    return Response.json(await judgeItems(items, city));
  } catch (err) {
    return errorResponse(err);
  }
}
