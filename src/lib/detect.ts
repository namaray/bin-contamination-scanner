import "server-only";
import { cached, hashKey } from "./cache";
import { generateJson } from "./gemini";
import { CONDITIONS, MATERIALS, type Box, type DetectedItem } from "./types";

const SYSTEM = `You are an inspector at a recycling facility, looking at a photo of the inside of a household recycling bin or cart.

List every distinct visible item that is inside the bin or sticking out of it, including partially hidden ones. Do NOT list the bin itself, its lid, its liner, or labels, stickers, notices or tags attached to the bin. Do NOT list anything lying outside the bin (on the ground, in other bins). Treat a plastic bag as its own item; if it holds other items, give it the condition "bagged". Do not merge separate items into one.

For each item:
- label: a short, specific name ("greasy pizza box", "PET water bottle", "plastic grocery bag of bottles").
- material: the main material.
- conditions: every condition that is visible. Use "clean" only if nothing else applies. "cap_on" means a bottle cap or jar lid is still attached. "greasy" means oil or grease staining. "food_residue" means visible food left on or in it.
- box_2d: tight bounding box [ymin, xmin, ymax, xmax] normalized to 0-1000.
- note: optional, one short phrase on anything a sorter would care about (e.g. "half the lid is clean").

Report only what you can see. If the image is not a bin or contains no waste, return an empty list.`;

/**
 * Benchmark-only variant for photos that are not bins (litter on the ground,
 * rubbish piles). Same item instructions and output, minus the bin-only rules.
 */
const SYSTEM_ANY = `You are an inspector at a recycling facility, looking at a photo that contains waste: litter on the ground, a rubbish pile, or a bin.

List every distinct visible piece of waste, including small and partially hidden ones. Do not list things that are not waste (ground, plants, furniture, vehicles, bins themselves). Treat a plastic bag as its own item; if it holds other items, give it the condition "bagged". Do not merge separate items into one.

For each item:
- label: a short, specific name ("crushed soda can", "PET water bottle", "cigarette butt").
- material: the main material.
- conditions: every condition that is visible. Use "clean" only if nothing else applies.
- box_2d: tight bounding box [ymin, xmin, ymax, xmax] normalized to 0-1000.

Report only what you can see. If there is no waste, return an empty list.`;

export type DetectContext = "bin" | "any";

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          material: { type: "string", enum: [...MATERIALS] },
          conditions: { type: "array", items: { type: "string", enum: [...CONDITIONS] } },
          box_2d: { type: "array", items: { type: "integer" } },
          note: { type: "string" },
        },
        required: ["label", "material", "conditions", "box_2d"],
      },
    },
  },
  required: ["items"],
};

interface RawItem {
  label: string;
  material: DetectedItem["material"];
  conditions: DetectedItem["conditions"];
  box_2d: number[];
  note?: string;
}

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));

/** Same photo + same prompt = same answer from the cache, at no quota cost. */
export function detectItems(imageBase64: string, mimeType: string, context: DetectContext = "bin") {
  const system = context === "any" ? SYSTEM_ANY : SYSTEM;
  const key = hashKey(system, JSON.stringify(SCHEMA), mimeType, imageBase64);
  return cached("detect", key, () => runDetect(imageBase64, mimeType, system));
}

async function runDetect(imageBase64: string, mimeType: string, system: string) {
  const result = await generateJson<{ items: RawItem[] }>({
    task: "vision",
    system,
    parts: [
      { inline_data: { mime_type: mimeType, data: imageBase64 } },
      { text: "Inspect this bin and list every item." },
    ],
    schema: SCHEMA,
    thinkingLevel: process.env.GEMINI_THINKING_DETECT,
    // A hung model shouldn't eat the whole budget; move down the chain instead.
    timeoutMs: 45_000,
    deadlineMs: 150_000,
  });

  const items: DetectedItem[] = (result.data.items ?? [])
    .slice(0, 40)
    .filter((it) => Array.isArray(it.box_2d) && it.box_2d.length === 4)
    .map((it, i) => {
      const [y0, x0, y1, x1] = it.box_2d.map(clamp);
      const box: Box = [Math.min(y0, y1), Math.min(x0, x1), Math.max(y0, y1), Math.max(x0, x1)];
      return {
        id: `i${i + 1}`,
        label: it.label,
        material: it.material,
        conditions: it.conditions?.length ? it.conditions : ["clean"],
        box,
        ...(it.note ? { note: it.note } : {}),
      };
    });

  return { items, model: result.model, ms: result.ms };
}
