# Binspector

**One photo of your recycling bin. Every contaminant circled, by your city's own rules.**

Most recycling apps answer one question about one item: *"is this recyclable?"* But contamination doesn't happen one item at a time. It happens in the bin: a bag of bottles tied shut, a greasy pizza box, a coffee cup with the lid on, food scraps on top. And whether each of those is a problem depends on **where you live**.

Binspector looks at the whole bin before it goes out, finds every item, and checks each one against your city's official recycling rules. Every verdict quotes the exact line from the city's guide it is based on.

## What it does

- **Scans the whole bin.** Take one photo of the open bin. Binspector outlines every item and notes its material and condition: greasy, food residue, cap on, bagged, liquid inside.
- **Uses your city's real rules.** Each item gets a verdict: **OK**, **needs a fix** (with the fix, e.g. "empty the bottles out of the bag"), **contaminant** (and where it goes instead), or **not covered** when the city's guide doesn't say.
- **Shows its evidence.** Every verdict links to the rule it relied on, quoted word for word from the city's guide, with a link to the source (and the page number for PDFs).
- **Works for any city.** Paste a link to your city's recycling guide, PDF or web page, and Binspector turns it into a rule set. Rules are kept only if their quote is found word for word in the source, so the model can't invent rules.
- **Gives a contamination score.** The share of items that would contaminate the bin, so you can fix it before pickup.

### The same bin, three cities

Rules really do differ. With the rules preloaded in this repo:

| Item | San Francisco | New York City | Toronto |
|---|---|---|---|
| Plastic grocery bag | Not mentioned in the guide | Not accepted (soft plastic) | Accepted in the Blue Bin |
| Foam takeout container | Not mentioned in the guide | Not accepted | Accepted (with conditions) |
| Glass jar with its lid | Accepted if clean, dry and empty | Accepted, lids too | Accepted, "lids off" |
| Greasy pizza box | Compost ("dirty paper") | Accepted if lightly soiled | Accepted if empty |

A generic "is it recyclable?" answer can't be right in all three places. Switch cities in the app and the verdicts change with them.

## How it works

```
photo ──► 1. Find items (vision model)
              boxes + material + condition for every item in the bin
       ──► 2. Check against city rules (text model)
              verdict + fix + destination per item, citing rule ids
       ──► 3. Verify citations
              drop any rule id the model made up; no citation means "not covered"

city guide (PDF / web page) ──► extract rules with verbatim quotes
                             ──► keep only quotes found word for word in the source
```

- **Two stages.** Detection runs once per photo. Switching cities only reruns the rule check, which is a small text request.
- **Grounded verdicts.** The rule check may only cite rules from the city's list. Unknown rule ids are removed, and a verdict left with no valid citation becomes "not covered".
- **Built for the free Gemini tier.** Each model allows only about 20 free requests a day, so Binspector:
  - tries a chain of models and skips any whose daily quota is used up,
  - caches every result on disk, so the same photo or city check is never paid for twice,
  - ships sample scans with precomputed results, so trying the app costs nothing.

**Stack:** Next.js 16 (App Router), TypeScript, Tailwind CSS, the Gemini API (structured JSON output with bounding boxes), and `unpdf` to read PDF guides.

## Run it locally

You need Node.js 20+ and a free Google AI Studio API key from https://aistudio.google.com/apikey.

```bash
git clone https://github.com/namaray/bin-contamination-scanner.git
cd bin-contamination-scanner
npm install
cp .env.example .env.local   # then paste your key after GEMINI_API_KEY=
npm run dev
```

Open http://localhost:3000. Pick a sample scan to try it without using any quota, or take or upload a photo of your own bin.

### Configuration

All settings live in `.env.local` (see [`.env.example`](.env.example)):

| Variable | What it does |
|---|---|
| `GEMINI_API_KEY` | Your Google AI Studio key (required) |
| `GEMINI_MODEL` | Vision model tried first for finding items |
| `GEMINI_VISION_FALLBACKS` | Comma-separated vision models to fall back to |
| `GEMINI_TEXT_MODELS` | Comma-separated models for rule checks and guide import |

## Cities

Preloaded rule sets, generated from each city's official guide:

| City | Rules | Source |
|---|---|---|
| San Francisco | 27 | [Recology SF guide (PDF)](https://www.recology.com/wp-content/uploads/2024/02/english-Tri-fold-2024.pdf), [Recology: Better at the Bin](https://www.recology.com/better-at-the-bin/) |
| New York City | 51 | [DSNY: Metal, Glass, Plastic & Cartons](https://www.nyc.gov/site/dsny/collection/get-rid-of/metal-glass-plastic-cartons.page), [DSNY: Mixed Paper & Cardboard](https://www.nyc.gov/site/dsny/collection/get-rid-of/mixed-paper-cardboard.page) |
| Toronto | 56 | [City of Toronto: What goes in my Blue Bin](https://www.toronto.ca/services-payments/recycling-organics-garbage/houses/what-goes-in-my-blue-bin) |

Rules are only as complete as the guide they come from. San Francisco's guide, for example, doesn't mention plastic bags or foam, so Binspector answers "not covered" for those instead of guessing.

To add a city, click **+ Add your city** in the app and paste a link to its guide.

## Evaluation

`npm run eval` scores Binspector against hand-labeled test photos. It compares Binspector with a **generic baseline**: the same detected items, judged with general recycling knowledge instead of the city's rules, the way a typical "is this recyclable?" app works.

First run, on 2 photos (7 items × 3 cities = 21 verdicts):

| | Binspector | Generic baseline |
|---|---|---|
| Exact verdict correct | 76% | 57% |
| Flags that were real problems | 91% | 62% |
| Contaminants caught | 63% | 100% |

City rules make verdicts more accurate and cut false alarms. The baseline flags almost everything, so it catches every contaminant but cries wolf. Binspector's main miss so far is a bag of rubbish it judged fixable ("take the recyclables out") rather than a contaminant.

**This is a tiny, early test set** and the labels still need an independent check, so treat these numbers as a smoke test, not a result. See [`eval/README.md`](eval/README.md) to add photos and label them at `/label` (dev only). Full results are in [`eval/results.md`](eval/results.md).

### Finding items on outside data (TACO)

To test item-finding on photos we didn't label ourselves, `npm run eval:detect` runs 40 cluttered photos from the [TACO litter dataset](http://tacodataset.org), with 892 items labeled by the TACO team:

| Item size | Found |
|---|---|
| Large (≥1% of the photo: bottles, boxes, bags) | **89%** of 62 |
| Small (0.1–1%: cans, cups, wrappers) | **63%** of 171 |
| Tiny (<0.1%: cigarette butts, caps, fragments) | 12% of 659 |

88% of detections matched a labeled item, a lower bound since TACO doesn't label every piece of litter. Binspector reliably finds the items that contaminate a bin, and misses the tiny litter a bin photo rarely needs. On TACO's one photo of an actual recycling bin, it found 11 of 13 items. TACO has no per-city verdicts, so this tests finding items only. These runs used Gemini Flash models because the preferred model was overloaded. Details: [`eval/benchmark/results.md`](eval/benchmark/results.md).

## Project layout

```
src/app/            pages and API routes (/api/scan, /api/judge, /api/cities, /api/labels)
src/components/     Binspector.tsx (the app), Labeler.tsx (eval labeling)
src/lib/            detect.ts, judge.ts, ingest.ts (city guides), gemini.ts, cache.ts
src/data/           preloaded city rules and sample scans
scripts/            build-samples.mjs, eval.mjs
eval/               test photos, labels and results
```

## Limitations

- **Free tier limits.** About 20 requests per model per day. Detection quality depends on which model is available when you scan.
- **Photos.** Items hidden under others can't be seen. Shoot straight down into the bin in good light.
- **Rule coverage.** Rule sets are only as complete as each city's guide, and guides change.
- **Not official advice.** Binspector cites official guides, but your city's collection service has the final word.

## Credits

Sample and test photos come from Wikimedia Commons:

- ["Example of contaminated recycling bin"](https://commons.wikimedia.org/wiki/File:Example_of_contaminated_recycling_bin.jpg) by quellatizia, CC BY-SA 4.0
- ["Contaminated" Recycling bin](https://commons.wikimedia.org/wiki/File:%22Contaminated%22_Recycling_bin.jpg) by Alan Stanton, CC BY-SA 2.0

Recycling rules are quoted from the official guides of each city listed above.
