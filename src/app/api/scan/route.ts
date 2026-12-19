import { detectItems } from "@/lib/detect";
import { errorResponse } from "@/lib/gemini";

export const maxDuration = 300;

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const match = typeof body?.image === "string" ? body.image.match(/^data:([\w/+.-]+);base64,(.+)$/) : null;
  if (!match || !ALLOWED.has(match[1])) {
    return Response.json({ error: "Send a JPEG, PNG or WebP image." }, { status: 400 });
  }
  if (match[2].length > 5_500_000) {
    return Response.json({ error: "Image is too large." }, { status: 413 });
  }

  try {
    // "any" is for the item-finding benchmark on photos that aren't bins.
    const context = body?.context === "any" ? "any" : "bin";
    return Response.json(await detectItems(match[2], match[1], context));
  } catch (err) {
    return errorResponse(err);
  }
}
