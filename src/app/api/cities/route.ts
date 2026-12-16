import { PRELOADED } from "@/data/cities";
import { errorResponse } from "@/lib/gemini";
import { ingestGuide } from "@/lib/ingest";

export const maxDuration = 300;

export async function GET() {
  return Response.json({ cities: PRELOADED });
}

/** Turns a city's recycling guide (PDF or web page) into a cited rule set. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : undefined;
  if (!url) return Response.json({ error: "Paste a link to your city's recycling guide." }, { status: 400 });

  try {
    const { city, model, ms, dropped } = await ingestGuide(url, name);
    if (city.rules.length < 3) {
      return Response.json(
        { error: "Couldn't find enough recycling rules on that page. Try the city's 'what goes in the bin' page or PDF." },
        { status: 422 },
      );
    }
    return Response.json({ city, model, ms, dropped });
  } catch (err) {
    if (err instanceof Error && !("status" in err)) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    return errorResponse(err);
  }
}
