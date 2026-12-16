// Runs each sample photo through the real pipeline (scan + every preloaded city)
// and saves the results to src/data/samples.json, so the app can show sample
// scans without spending any Gemini quota. Needs `npm run dev` running.
// Results are cached server-side, so re-running only pays for what changed.
//
//   node scripts/build-samples.mjs [http://localhost:3000]

import { readFile, writeFile } from "node:fs/promises";

const BASE = process.argv[2] ?? "http://localhost:3000";

const SAMPLES = [
  {
    id: "co-mingled-bin",
    title: "Office co-mingled bin",
    image: "/samples/co-mingled-bin.jpg",
    credit: "quellatizia",
    license: "CC BY-SA 4.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Example_of_contaminated_recycling_bin.jpg",
  },
  {
    id: "tagged-bin",
    title: "Kerbside bin, tagged by the council",
    image: "/samples/tagged-bin.jpg",
    credit: "Alan Stanton",
    license: "CC BY-SA 2.0",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:%22Contaminated%22_Recycling_bin.jpg",
  },
];

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${path}: ${json.error ?? res.status}`);
  return json;
}

const { cities } = await (await fetch(`${BASE}/api/cities`)).json();
const out = [];

for (const sample of SAMPLES) {
  const bytes = await readFile(new URL(`../public${sample.image}`, import.meta.url));
  const scan = await post("/api/scan", { image: `data:image/jpeg;base64,${bytes.toString("base64")}` });
  console.log(`${sample.id}: ${scan.items.length} items (${scan.model}${scan.cached ? ", cached" : ""})`);

  const verdicts = {};
  for (const city of cities) {
    const res = await post("/api/judge", { cityId: city.id, items: scan.items });
    verdicts[city.id] = res.verdicts;
    const counts = res.verdicts.reduce((a, v) => ({ ...a, [v.status]: (a[v.status] ?? 0) + 1 }), {});
    console.log(`  ${city.name}: ${JSON.stringify(counts)} (${res.model}${res.cached ? ", cached" : ""})`);
  }
  out.push({ ...sample, model: scan.model, items: scan.items, verdicts });
}

await writeFile(new URL("../src/data/samples.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("Wrote src/data/samples.json");
