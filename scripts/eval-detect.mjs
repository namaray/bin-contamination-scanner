// Item-finding benchmark on outside data: TACO litter photos labeled by the TACO
// team (not by us). Tests only whether Binspector finds the labeled items; TACO
// has no per-city verdicts. Prepare the photos first:
//
//   python3 -P scripts/prepare-taco.py
//   npm run dev                 # in another terminal
//   npm run eval:detect         # writes eval/benchmark/results.md
//
// Every photo runs with the "any" detection context (bin-only rules relaxed,
// since TACO photos are mostly litter on the ground). "Trash" scenes also run
// with the app's normal bin instructions. Results are cached server-side, so a
// run stopped by the free-tier quota resumes where it left off.

import { readFile, writeFile } from "node:fs/promises";

const BASE = process.argv[2] ?? "http://localhost:3000";
const DIR = new URL("../eval/benchmark/", import.meta.url);
const PAUSE_MS = 4000; // stay under the free tier's per-minute limit
const SIZES = [
  ["tiny (<0.1% of photo)", 0, 0.001],
  ["small (0.1–1%)", 0.001, 0.01],
  ["large (≥1%)", 0.01, Infinity],
];

class QuotaError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scan(image, context) {
  const bytes = await readFile(new URL(`taco/images/${image}`, DIR));
  const res = await fetch(`${BASE}/api/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: `data:image/jpeg;base64,${bytes.toString("base64")}`, context }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 429) throw new QuotaError(json.error ?? "quota");
  if (!res.ok) throw new Error(`${image}: ${json.error ?? res.status}`);
  return json;
}

function iou(a, b) {
  const ih = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iw = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ih * iw;
  const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return union > 0 ? inter / union : 0;
}

/** Greedy one-to-one matching; returns the set of matched label indexes and prediction count matched. */
function match(labeled, predicted, threshold) {
  const pairs = [];
  labeled.forEach((l, li) => predicted.forEach((p, pi) => pairs.push([iou(l.box, p.box), li, pi])));
  pairs.sort((x, y) => y[0] - x[0]);
  const usedL = new Set();
  const usedP = new Set();
  for (const [score, li, pi] of pairs) {
    if (score < threshold) break;
    if (usedL.has(li) || usedP.has(pi)) continue;
    usedL.add(li);
    usedP.add(pi);
  }
  return { matchedLabels: usedL, matchedPreds: usedP.size };
}

const labels = JSON.parse(await readFile(new URL("taco/labels.json", DIR), "utf8"));
const runs = [
  ...labels.map((l) => ({ label: l, context: "any" })),
  ...labels.filter((l) => l.scene === "trash").map((l) => ({ label: l, context: "bin" })),
];

const results = [];
let stoppedBy = null;
let fresh = 0;
for (const run of runs) {
  try {
    const res = await scan(run.label.image, run.context);
    results.push({ ...run, items: res.items, model: res.model, cached: res.cached });
    console.log(`✓ ${run.label.image} [${run.context}] ${run.label.items.length} labeled, ${res.items.length} found (${res.model}${res.cached ? ", cached" : ""})`);
    if (!res.cached) {
      fresh++;
      await sleep(PAUSE_MS);
    }
  } catch (err) {
    if (err instanceof QuotaError) {
      stoppedBy = err.message;
      console.log(`\nStopped by quota after ${results.length} of ${runs.length} scans. Run again later; finished scans are cached.`);
      break;
    }
    console.log(`✗ ${run.label.image} [${run.context}]: ${err.message}`);
  }
}

function score(subset, threshold) {
  const s = { photos: subset.length, labeled: 0, predicted: 0, matchedPreds: 0, bySize: SIZES.map(() => ({ n: 0, found: 0 })) };
  for (const r of subset) {
    const { matchedLabels, matchedPreds } = match(r.label.items, r.items, threshold);
    s.labeled += r.label.items.length;
    s.predicted += r.items.length;
    s.matchedPreds += matchedPreds;
    r.label.items.forEach((it, i) => {
      const b = SIZES.findIndex(([, lo, hi]) => it.areaFrac >= lo && it.areaFrac < hi);
      s.bySize[b].n++;
      if (matchedLabels.has(i)) s.bySize[b].found++;
    });
  }
  s.found = s.bySize.reduce((a, b) => a + b.found, 0);
  return s;
}

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : "n/a");
const anyRuns = results.filter((r) => r.context === "any");
const binRuns = results.filter((r) => r.context === "bin");
const trashAny = anyRuns.filter((r) => r.label.scene === "trash");
const models = [...new Set(results.map((r) => r.model))];
const byModel = models.map((m) => `${m} (${results.filter((r) => r.model === m).length})`).join(", ");

function table(rows) {
  const head = `| | ${rows.map(([name]) => name).join(" | ")} |\n|---|${rows.map(() => "---|").join("")}`;
  const line = (title, f) => `| ${title} | ${rows.map(([, s]) => f(s)).join(" | ")} |`;
  return [
    head,
    line("Photos", (s) => s.photos),
    line("Labeled items", (s) => s.labeled),
    line("Items found (recall)", (s) => `${pct(s.found, s.labeled)} (${s.found})`),
    ...SIZES.map(([name], i) => line(`  ${name}`, (s) => `${pct(s.bySize[i].found, s.bySize[i].n)} of ${s.bySize[i].n}`)),
    line("Detections matching a label", (s) => `${pct(s.matchedPreds, s.predicted)} of ${s.predicted}`),
  ].join("\n");
}

const md = `# Item-finding benchmark (TACO)

Run ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · ${results.length} of ${runs.length} scans${stoppedBy ? " · **partial: stopped by the free-tier quota, rerun to finish**" : ""}

Outside data: ${labels.length} photos from [TACO](http://tacodataset.org) (Trash Annotations in Context), labeled by the TACO team, not by us. TACO says what each item is, not what a city's rules say about it, so this tests **finding items only**, not verdicts.

Models: ${byModel || "n/a"}

## All photos (benchmark mode)

Detection instructions with the bin-only rules relaxed, because most TACO photos are litter on the ground, not bins. An item counts as found when a detected box overlaps its label with IoU ≥ 0.3 (≥ 0.5 in the second column).

${table([["IoU ≥ 0.3", score(anyRuns, 0.3)], ["IoU ≥ 0.5", score(anyRuns, 0.5)]])}

## Rubbish-pile scenes: benchmark mode vs. the app's bin instructions

TACO's "Trash" scenes are piles of rubbish, the closest TACO gets to a bin. The app's own instructions only list items inside a bin and return nothing for non-bin photos, so they are expected to find less here.

${table([["Benchmark mode", score(trashAny, 0.3)], ["App's bin instructions", score(binRuns, 0.3)]])}

## How to read this

- **Recall by size matters most.** Over 40% of TACO's labels are tiny (cigarette butts, bottle caps, fragments) that a recycling-bin photo would rarely need. Large items are the ones that contaminate a bin.
- **"Detections matching a label" is a lower bound on precision.** TACO doesn't label every piece of litter in a photo, so some unmatched detections are real items.
- **Models vary.** The free tier switches models when one runs out of daily quota; see the per-photo table.

## Per photo

| Photo | Scene | Mode | Labeled | Found (IoU ≥ 0.3) | Detected | Model |
|---|---|---|---|---|---|---|
${results
  .map((r) => {
    const { matchedLabels } = match(r.label.items, r.items, 0.3);
    return `| ${r.label.image} | ${r.label.scene} | ${r.context} | ${r.label.items.length} | ${matchedLabels.size} | ${r.items.length} | ${r.model} |`;
  })
  .join("\n")}

Photos: TACO dataset (CC BY 4.0, some photos ODbL via OpenLitterMap). Not stored in this repo; see \`scripts/prepare-taco.py\`.
`;

await writeFile(new URL("results.md", DIR), md);
await writeFile(
  new URL("results.json", DIR),
  JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      partial: !!stoppedBy,
      models: byModel,
      all: { iou30: score(anyRuns, 0.3), iou50: score(anyRuns, 0.5) },
      trash: { any: score(trashAny, 0.3), bin: score(binRuns, 0.3) },
      photos: results.map((r) => ({ image: r.label.image, scene: r.label.scene, context: r.context, model: r.model, labeled: r.label.items.length, detected: r.items.map((i) => i.label) })),
    },
    null,
    1,
  ) + "\n",
);
console.log(`\n${md}\nNew model calls this run: ${fresh}. Wrote eval/benchmark/results.md and results.json`);
