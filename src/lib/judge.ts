import "server-only";
import { cached, hashKey } from "./cache";
import { generateJson } from "./gemini";
import type { CityRules, DetectedItem, Status, Verdict } from "./types";

const SYSTEM = `You check items found in a household RECYCLING bin against one city's official recycling rules.

You get the city's rules (each with an id) and a list of detected items with their material and visible condition. For every item, decide:
- "ok": accepted in this recycling bin exactly as it is.
- "fix": accepted after a simple fix the resident can do now (remove cap, empty liquid, rinse, take out of the bag, tear off the greasy part, flatten). Give that fix.
- "contaminant": does not belong in this recycling bin at all. Say where it goes instead (trash, compost, a drop-off), using the city's rules when they say.
- "unclear": none of the rules cover it, or the photo doesn't show enough. Never guess a city rule that isn't listed.

Rules:
- Base every decision on the listed rules. Put the ids of the rules you relied on in ruleIds. Only use ids from the list. Use an empty list only for "unclear".
- Item condition matters: a greasy or food-soiled version of an accepted item may be a contaminant or need a fix, depending on the rules.
- Bagged recyclables: follow what the rules say about bags.
- action: one short imperative sentence for the resident (max 12 words).
- destination: the bin or place by the city's own name for it.
- reason: one short sentence explaining why, in plain words.`;

const SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          itemId: { type: "string" },
          status: { type: "string", enum: ["ok", "fix", "contaminant", "unclear"] },
          action: { type: "string" },
          destination: { type: "string" },
          reason: { type: "string" },
          ruleIds: { type: "array", items: { type: "string" } },
        },
        required: ["itemId", "status", "action", "destination", "reason", "ruleIds"],
      },
    },
  },
  required: ["verdicts"],
};

function rulesText(city: CityRules) {
  const bins = city.bins.map((b) => `${b.id}: ${b.name}`).join("; ");
  const rules = city.rules
    .map((r) => {
      const cond = r.condition ? ` | condition: ${r.condition}` : "";
      return `${r.id} | ${r.item} | ${r.verdict} | bin: ${r.bin || "-"}${cond} | "${r.quote}"`;
    })
    .join("\n");
  return `City: ${city.name} (${city.authority})\nBins: ${bins}\n\nRules (id | item | verdict | bin | condition | quote):\n${rules}`;
}

/** Same items + same city rules = cached verdicts, at no quota cost. */
export async function judgeItems(items: DetectedItem[], city: CityRules) {
  const key = hashKey(SYSTEM, rulesText(city), JSON.stringify(items.map((it) => [it.id, it.label, it.material, it.conditions, it.note])));
  const result = await cached("judge", key, () => runJudge(items, city));
  return { ...result, verdicts: result.verdicts.map((v) => ({ ...v, destination: binName(v.destination, city) })) };
}

/** Models sometimes answer with a bin's id ("bin: blue-bin"); show the city's own name for it. */
function binName(destination: string, city: CityRules) {
  const d = destination.replace(/^bin:\s*/i, "").trim();
  const bin = city.bins.find((b) => b.id === d || b.name.toLowerCase() === d.toLowerCase());
  if (bin) return bin.name;
  return d.charAt(0).toUpperCase() + d.slice(1);
}

async function runJudge(items: DetectedItem[], city: CityRules) {
  const itemList = items.map((it) => ({
    itemId: it.id,
    label: it.label,
    material: it.material,
    conditions: it.conditions,
    ...(it.note ? { note: it.note } : {}),
  }));

  const result = await generateJson<{ verdicts: Verdict[] }>({
    system: SYSTEM,
    parts: [
      { text: rulesText(city) },
      { text: `Items found in the recycling bin:\n${JSON.stringify(itemList, null, 1)}` },
    ],
    schema: SCHEMA,
    // Low thinking: ~3s instead of ~40s, same verdicts in testing.
    thinkingLevel: process.env.GEMINI_THINKING_JUDGE || "low",
    // A small request: cut hung calls short and retry rather than wait a full minute.
    timeoutMs: 25_000,
    deadlineMs: 90_000,
  });

  // Never trust a rule id the model made up: keep only ids that exist.
  const validIds = new Set(city.rules.map((r) => r.id));
  const byItem = new Map(result.data.verdicts.map((v) => [v.itemId, v]));
  const statuses = new Set<Status>(["ok", "fix", "contaminant", "unclear"]);

  const verdicts: Verdict[] = items.map((it) => {
    const v = byItem.get(it.id);
    if (!v || !statuses.has(v.status)) {
      return {
        itemId: it.id,
        status: "unclear",
        action: "Check your city's guide for this item.",
        destination: "-",
        reason: "Couldn't match this item to a rule.",
        ruleIds: [],
      };
    }
    const ruleIds = (v.ruleIds ?? []).filter((id) => validIds.has(id));
    // A verdict with no surviving citation isn't backed by the city's rules.
    const status: Status = ruleIds.length === 0 && v.status !== "unclear" ? "unclear" : v.status;
    return { ...v, status, ruleIds };
  });

  return { verdicts, model: result.model, ms: result.ms };
}

// ---------------------------------------------------------------------------
// Baseline for the eval: what a typical "is this recyclable?" app does.
// Same detected items, same model chain, but general recycling knowledge
// instead of the city's own rules. Not used by the app itself.

const GENERIC_SYSTEM = `You are a recycling assistant. You check items found in a household RECYCLING bin using general, widely accepted recycling guidance. You do not know which city the bin is in.

For every item, decide:
- "ok": belongs in a recycling bin as it is.
- "fix": recyclable after a simple fix (remove cap, empty, rinse, take out of the bag, tear off the greasy part).
- "contaminant": does not belong in a recycling bin.
- "unclear": you can't tell.

action: one short imperative sentence (max 12 words). destination: where it goes. reason: one short sentence.`;

const GENERIC_SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          itemId: { type: "string" },
          status: { type: "string", enum: ["ok", "fix", "contaminant", "unclear"] },
          action: { type: "string" },
          destination: { type: "string" },
          reason: { type: "string" },
        },
        required: ["itemId", "status", "action", "destination", "reason"],
      },
    },
  },
  required: ["verdicts"],
};

export function judgeGeneric(items: DetectedItem[]) {
  const itemList = items.map((it) => ({ itemId: it.id, label: it.label, material: it.material, conditions: it.conditions, ...(it.note ? { note: it.note } : {}) }));
  const key = hashKey(GENERIC_SYSTEM, JSON.stringify(itemList));
  return cached("judge-generic", key, async () => {
    const result = await generateJson<{ verdicts: Omit<Verdict, "ruleIds">[] }>({
      system: GENERIC_SYSTEM,
      parts: [{ text: `Items found in the recycling bin:\n${JSON.stringify(itemList, null, 1)}` }],
      schema: GENERIC_SCHEMA,
      thinkingLevel: process.env.GEMINI_THINKING_JUDGE || "low",
      timeoutMs: 25_000,
      deadlineMs: 90_000,
    });
    const byItem = new Map(result.data.verdicts.map((v) => [v.itemId, v]));
    const verdicts: Verdict[] = items.map((it) => {
      const v = byItem.get(it.id);
      return v
        ? { ...v, ruleIds: [] }
        : { itemId: it.id, status: "unclear", action: "", destination: "-", reason: "No answer for this item.", ruleIds: [] };
    });
    return { verdicts, model: result.model, ms: result.ms };
  });
}
