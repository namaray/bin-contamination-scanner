// Scores Binspector against hand-labeled test photos, and against a baseline that
// sees the same detected items but judges them with general recycling knowledge
// instead of the city's rules (what a typical "is this recyclable?" app does).
//
//   npm run dev            # in another terminal
//   npm run eval           # writes eval/results.md and eval/results.json
//
// Only labels marked "reviewed" in /label are scored. Every model call goes
// through the server cache, so if the free quota runs out mid-run, just run it
// again later: finished work is not redone.

import { readdir, readFile, writeFile } from "node:fs/promises";

const BASE = process.argv[2] ?? "http://localhost:3000";
const EVAL = new URL("../eval/", import.meta.url);
const IOU_MATCH = 0.3;
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const PROBLEM = new Set(["fix", "contaminant"]);

class QuotaError extends Error {}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json.error ?? `HTTP ${res.status}`;
    if (res.status === 429) throw new QuotaError(msg);
    throw new Error(`${path}: ${msg}`);
  }
  return json;
}

function iou(a, b) {
  const [ay0, ax0, ay1, ax1] = a;
  const [by0, bx0, by1, bx1] = b;
  const ih = Math.max(0, Math.min(ay1, by1) - Math.max(ay0, by0));
  const iw = Math.max(0, Math.min(ax1, bx1) - Math.max(ax0, bx0));
  const inter = ih * iw;
  const union = (ay1 - ay0) * (ax1 - ax0) + (by1 - by0) * (bx1 - bx0) - inter;
  return union > 0 ? inter / union : 0;
}

/** Greedy one-to-one matching of labeled items to predicted items by box overlap. */
function match(labeled, predicted) {
  const pairs = [];
  labeled.forEach((l, li) => predicted.forEach((p, pi) => pairs.push([iou(l.box, p.box), li, pi])));
  pairs.sort((a, b) => b[0] - a[0]);
  const usedL = new Set();
  const usedP = new Set();
  const map = new Map(); // labeled index -> predicted index
  for (const [score, li, pi] of pairs) {
    if (score < IOU_MATCH || usedL.has(li) || usedP.has(pi)) continue;
    usedL.add(li);
    usedP.add(pi);
    map.set(li, pi);
  }
  return map;
}

const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : "n/a");
const ratio = (n, d) => (d ? n / d : null);

// --- load reviewed labels ------------------------------------------------------
const labelFiles = (await readdir(new URL("labels/", EVAL)).catch(() => [])).filter((f) => f.endsWith(".json"));
const labels = [];
let skipped = 0;
for (const f of labelFiles) {
  const label = JSON.parse(await readFile(new URL(`labels/${f}`, EVAL), "utf8"));
  if (label.reviewed) labels.push(label);
  else skipped++;
}
if (!labels.length) {
  console.log(`No reviewed labels yet (${skipped} drafts). Label photos at ${BASE}/label first.`);
  process.exit(1);
}

const { cities } = await (await fetch(`${BASE}/api/cities`)).json();
const cityIds = cities.map((c) => c.id).filter((id) => labels.some((l) => l.items.some((it) => it.expected[id])));
const cityName = Object.fromEntries(cities.map((c) => [c.id, c.name]));

// --- run -----------------------------------------------------------------------
const perImage = [];
const models = new Set();
let stoppedBy = null;

for (const label of labels) {
  try {
    const ext = label.image.split(".").pop().toLowerCase();
    const bytes = await readFile(new URL(`images/${label.image}`, EVAL));
    const scan = await post("/api/scan", { image: `data:${MIME[ext]};base64,${bytes.toString("base64")}` });
    models.add(`detect: ${scan.model}`);

    const binspector = {};
    for (const id of cityIds) {
      const res = await post("/api/judge", { cityId: id, items: scan.items });
      binspector[id] = new Map(res.verdicts.map((v) => [v.itemId, v.status]));
      if (res.model) models.add(`rules: ${res.model}`);
    }
    const base = await post("/api/judge", { baseline: true, items: scan.items });
    const baseline = new Map(base.verdicts.map((v) => [v.itemId, v.status]));
    if (base.model) models.add(`baseline: ${base.model}`);

    perImage.push({ label, items: scan.items, binspector, baseline, matches: match(label.items, scan.items) });
    console.log(`✓ ${label.image}: ${label.items.length} labeled, ${scan.items.length} detected`);
  } catch (err) {
    if (err instanceof QuotaError) {
      stoppedBy = err.message;
      console.log(`\nStopped: ${err.message}\nScored ${perImage.length} of ${labels.length} photos. Run again later; finished calls are cached.`);
      break;
    }
    throw err;
  }
}

// --- score ---------------------------------------------------------------------
const det = { labeled: 0, predicted: 0, matched: 0 };
const blank = () => ({ n: 0, correct: 0, flagged: 0, flaggedRight: 0, problems: 0, problemsCaught: 0, contaminants: 0, contaminantsCaught: 0, unclear: 0, disagreeN: 0, disagreeCorrect: 0 });
const sys = { binspector: blank(), baseline: blank() };
let endToEndProblems = 0;
let endToEndCaught = 0;
const rateErrors = { binspector: [], baseline: [] };

for (const r of perImage) {
  det.labeled += r.label.items.length;
  det.predicted += r.items.length;
  det.matched += r.matches.size;

  r.label.items.forEach((li, idx) => {
    const statuses = cityIds.map((c) => li.expected[c]).filter(Boolean);
    const disagree = new Set(statuses).size > 1;
    const pi = r.matches.get(idx);
    const pred = pi === undefined ? null : r.items[pi];

    for (const c of cityIds) {
      const want = li.expected[c];
      if (!want) continue;
      if (PROBLEM.has(want)) {
        endToEndProblems++;
        if (pred && PROBLEM.has(r.binspector[c].get(pred.id))) endToEndCaught++;
      }
      if (!pred) continue;
      for (const [name, got] of [["binspector", r.binspector[c].get(pred.id)], ["baseline", r.baseline.get(pred.id)]]) {
        const s = sys[name];
        s.n++;
        if (got === want) s.correct++;
        if (got === "unclear") s.unclear++;
        if (PROBLEM.has(got)) {
          s.flagged++;
          if (PROBLEM.has(want)) s.flaggedRight++;
        }
        if (PROBLEM.has(want)) {
          s.problems++;
          if (PROBLEM.has(got)) s.problemsCaught++;
        }
        if (want === "contaminant") {
          s.contaminants++;
          if (got === "contaminant") s.contaminantsCaught++;
        }
        if (disagree) {
          s.disagreeN++;
          if (got === want) s.disagreeCorrect++;
        }
      }
    }
  });

  // Contamination rate per photo and city: share of items that are contaminants.
  for (const c of cityIds) {
    if (!r.label.items.every((it) => it.expected[c])) continue;
    const truth = r.label.items.filter((it) => it.expected[c] === "contaminant").length / Math.max(1, r.label.items.length);
    const n = Math.max(1, r.items.length);
    const b = r.items.filter((it) => r.binspector[c].get(it.id) === "contaminant").length / n;
    const g = r.items.filter((it) => r.baseline.get(it.id) === "contaminant").length / n;
    rateErrors.binspector.push(Math.abs(b - truth) * 100);
    rateErrors.baseline.push(Math.abs(g - truth) * 100);
  }
}

const mae = (xs) => (xs.length ? `${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1)} pts` : "n/a");
const row = (name, f) => `| ${name} | ${f(sys.binspector)} | ${f(sys.baseline)} |`;

const md = `# Binspector evaluation

Run ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · ${perImage.length} of ${labels.length} reviewed photos scored${skipped ? ` · ${skipped} unreviewed drafts skipped` : ""}${stoppedBy ? `\n\n**Partial run**: stopped by the free-tier quota. Rerun later to finish.` : ""}

Cities: ${cityIds.map((c) => cityName[c]).join(", ")}
Models: ${[...models].join(", ") || "n/a"}

## Finding items

| | |
|---|---|
| Labeled items | ${det.labeled} |
| Items detected | ${det.predicted} |
| Recall (labeled items found) | ${pct(det.matched, det.labeled)} |
| Precision (detections that are real items) | ${pct(det.matched, det.predicted)} |

An item counts as found when a detected box overlaps its labeled box (IoU ≥ ${IOU_MATCH}).

## Verdicts: city rules vs. generic recycling advice

Both columns judge the **same detected items**. The baseline uses general recycling knowledge, like a typical "is this recyclable?" app; Binspector uses the city's own rules. Scored on each found item × city (${sys.binspector.n} pairs).

| | Binspector | Generic baseline |
|---|---|---|
${row("Exact verdict correct", (s) => pct(s.correct, s.n))}
${row("Problems caught (fix or contaminant)", (s) => pct(s.problemsCaught, s.problems))}
${row("Flags that were real problems", (s) => pct(s.flaggedRight, s.flagged))}
${row("Contaminants caught", (s) => pct(s.contaminantsCaught, s.contaminants))}
${row("Correct where cities disagree", (s) => `${pct(s.disagreeCorrect, s.disagreeN)} (${s.disagreeN})`)}
${row("Answered “not covered”", (s) => pct(s.unclear, s.n))}
| Contamination-rate error per photo (mean) | ${mae(rateErrors.binspector)} | ${mae(rateErrors.baseline)} |

End to end (missed items count as missed problems): Binspector caught **${pct(endToEndCaught, endToEndProblems)}** of ${endToEndProblems} labeled problems.

"Where cities disagree" covers items whose correct verdict differs between cities. A generic answer cannot be right in every city for those.

## Per photo

| Photo | Labeled | Detected | Found |
|---|---|---|---|
${perImage.map((r) => `| ${r.label.image} | ${r.label.items.length} | ${r.items.length} | ${r.matches.size} |`).join("\n")}
`;

await writeFile(new URL("results.md", EVAL), md);
await writeFile(
  new URL("results.json", EVAL),
  JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      partial: !!stoppedBy,
      cities: cityIds,
      detection: det,
      binspector: sys.binspector,
      baseline: sys.baseline,
      endToEnd: { problems: endToEndProblems, caught: endToEndCaught },
      contaminationRateMae: { binspector: ratio(rateErrors.binspector.reduce((a, b) => a + b, 0), rateErrors.binspector.length), baseline: ratio(rateErrors.baseline.reduce((a, b) => a + b, 0), rateErrors.baseline.length) },
      photos: perImage.map((r) => ({
        image: r.label.image,
        labeled: r.label.items.map((it, i) => {
          const pi = r.matches.get(i);
          const pred = pi === undefined ? null : r.items[pi];
          return {
            label: it.label,
            expected: it.expected,
            detectedAs: pred?.label ?? null,
            binspector: pred ? Object.fromEntries(cityIds.map((c) => [c, r.binspector[c].get(pred.id)])) : null,
            baseline: pred ? r.baseline.get(pred.id) : null,
          };
        }),
        extraDetections: r.items.filter((_, pi) => ![...r.matches.values()].includes(pi)).map((it) => it.label),
      })),
    },
    null,
    1,
  ) + "\n",
);
console.log(`\n${md}\nWrote eval/results.md and eval/results.json`);
