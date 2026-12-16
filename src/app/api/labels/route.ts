import { evalEnabled, imagePath, listImages, readLabel, writeLabel } from "@/lib/evalFiles";
import type { EvalLabel } from "@/lib/types";

// Dev-only: reads and writes ground-truth labels in eval/labels.

export async function GET(request: Request) {
  if (!evalEnabled()) return new Response("Not found", { status: 404 });
  const image = new URL(request.url).searchParams.get("image");
  if (image) {
    if (!(await imagePath(image))) return Response.json({ error: "Unknown image" }, { status: 404 });
    return Response.json({ label: await readLabel(image) });
  }
  const images = await listImages();
  const list = await Promise.all(
    images.map(async (name) => {
      const label = await readLabel(name);
      return { name, status: !label ? "unlabeled" : label.reviewed ? "reviewed" : "draft", items: label?.items.length ?? 0 };
    }),
  );
  return Response.json({ images: list });
}

export async function POST(request: Request) {
  if (!evalEnabled()) return new Response("Not found", { status: 404 });
  const label = (await request.json().catch(() => null)) as EvalLabel | null;
  if (!label || typeof label.image !== "string" || !Array.isArray(label.items)) {
    return Response.json({ error: "Invalid label" }, { status: 400 });
  }
  if (!(await imagePath(label.image))) return Response.json({ error: "Unknown image" }, { status: 404 });
  await writeLabel(label);
  return Response.json({ ok: true });
}
