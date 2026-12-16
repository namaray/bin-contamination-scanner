import { readFile } from "node:fs/promises";
import { evalEnabled, imagePath } from "@/lib/evalFiles";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function GET(request: Request) {
  if (!evalEnabled()) return new Response("Not found", { status: 404 });
  const name = new URL(request.url).searchParams.get("name") ?? "";
  const file = await imagePath(name);
  if (!file) return new Response("Not found", { status: 404 });
  const ext = name.split(".").pop()!.toLowerCase();
  return new Response(new Uint8Array(await readFile(file)), {
    headers: { "Content-Type": TYPES[ext] ?? "application/octet-stream", "Cache-Control": "no-store" },
  });
}
