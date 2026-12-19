# Item-finding benchmark (TACO)

Run 2026-12-19 18:38 UTC · 52 of 52 scans

Outside data: 40 photos from [TACO](http://tacodataset.org) (Trash Annotations in Context), labeled by the TACO team, not by us. TACO says what each item is, not what a city's rules say about it, so this tests **finding items only**, not verdicts.

Models: gemini-3.5-flash (14), gemini-3.8-flash (6), gemini-3.5-flash-lite (31), gemini-3.1-flash-lite (1)

## All photos (benchmark mode)

Detection instructions with the bin-only rules relaxed, because most TACO photos are litter on the ground, not bins. An item counts as found when a detected box overlaps its label with IoU ≥ 0.3 (≥ 0.5 in the second column).

| | IoU ≥ 0.3 | IoU ≥ 0.5 |
|---|---|---|
| Photos | 40 | 40 |
| Labeled items | 892 | 892 |
| Items found (recall) | 27% (245) | 26% (235) |
|   tiny (<0.1% of photo) | 12% of 659 | 11% of 659 |
|   small (0.1–1%) | 63% of 171 | 63% of 171 |
|   large (≥1%) | 89% of 62 | 89% of 62 |
| Detections matching a label | 88% of 279 | 84% of 279 |

## Rubbish-pile scenes: benchmark mode vs. the app's bin instructions

TACO's "Trash" scenes are piles of rubbish, the closest TACO gets to a bin. The app's own instructions only list items inside a bin and return nothing for non-bin photos, so they are expected to find less here.

| | Benchmark mode | App's bin instructions |
|---|---|---|
| Photos | 12 | 12 |
| Labeled items | 144 | 144 |
| Items found (recall) | 46% (66) | 18% (26) |
|   tiny (<0.1% of photo) | 4% of 50 | 0% of 50 |
|   small (0.1–1%) | 57% of 54 | 0% of 54 |
|   large (≥1%) | 83% of 40 | 65% of 40 |
| Detections matching a label | 99% of 67 | 100% of 26 |

## How to read this

- **Recall by size matters most.** Over 40% of TACO's labels are tiny (cigarette butts, bottle caps, fragments) that a recycling-bin photo would rarely need. Large items are the ones that contaminate a bin.
- **"Detections matching a label" is a lower bound on precision.** TACO doesn't label every piece of litter in a photo, so some unmatched detections are real items.
- **Models vary.** The free tier switches models when one runs out of daily quota; see the per-photo table.

## Per photo

| Photo | Scene | Mode | Labeled | Found (IoU ≥ 0.3) | Detected | Model |
|---|---|---|---|---|---|---|
| taco-0362.jpg | trash | any | 38 | 10 | 10 | gemini-3.5-flash |
| taco-1353.jpg | trash | any | 22 | 3 | 4 | gemini-3.5-flash |
| taco-0455.jpg | trash | any | 20 | 16 | 16 | gemini-3.8-flash |
| taco-0099.jpg | trash | any | 13 | 11 | 11 | gemini-3.5-flash |
| taco-1453.jpg | trash | any | 12 | 3 | 3 | gemini-3.5-flash |
| taco-0098.jpg | trash | any | 10 | 7 | 7 | gemini-3.5-flash |
| taco-1215.jpg | trash | any | 9 | 4 | 4 | gemini-3.8-flash |
| taco-0689.jpg | trash | any | 7 | 5 | 5 | gemini-3.8-flash |
| taco-0409.jpg | trash | any | 4 | 2 | 2 | gemini-3.5-flash |
| taco-0209.jpg | trash | any | 3 | 1 | 1 | gemini-3.8-flash |
| taco-0212.jpg | trash | any | 3 | 2 | 2 | gemini-3.5-flash-lite |
| taco-0454.jpg | trash | any | 3 | 2 | 2 | gemini-3.5-flash |
| taco-1107.jpg | other | any | 90 | 13 | 16 | gemini-3.8-flash |
| taco-1321.jpg | other | any | 54 | 7 | 7 | gemini-3.5-flash |
| taco-0363.jpg | other | any | 37 | 6 | 6 | gemini-3.5-flash |
| taco-0426.jpg | other | any | 37 | 9 | 21 | gemini-3.8-flash |
| taco-0727.jpg | other | any | 37 | 5 | 5 | gemini-3.5-flash |
| taco-1112.jpg | other | any | 30 | 4 | 7 | gemini-3.5-flash-lite |
| taco-0630.jpg | other | any | 29 | 4 | 5 | gemini-3.5-flash |
| taco-1365.jpg | other | any | 28 | 4 | 4 | gemini-3.5-flash |
| taco-0326.jpg | other | any | 27 | 3 | 3 | gemini-3.5-flash |
| taco-0598.jpg | other | any | 26 | 0 | 4 | gemini-3.5-flash |
| taco-0325.jpg | other | any | 25 | 3 | 5 | gemini-3.5-flash-lite |
| taco-1314.jpg | other | any | 25 | 13 | 13 | gemini-3.1-flash-lite |
| taco-0327.jpg | other | any | 24 | 19 | 19 | gemini-3.5-flash-lite |
| taco-1213.jpg | other | any | 24 | 5 | 5 | gemini-3.5-flash-lite |
| taco-0135.jpg | other | any | 21 | 7 | 8 | gemini-3.5-flash-lite |
| taco-0853.jpg | other | any | 20 | 5 | 5 | gemini-3.5-flash-lite |
| taco-1123.jpg | other | any | 20 | 13 | 13 | gemini-3.5-flash-lite |
| taco-1239.jpg | other | any | 20 | 14 | 15 | gemini-3.5-flash-lite |
| taco-1246.jpg | other | any | 20 | 13 | 13 | gemini-3.5-flash-lite |
| taco-0788.jpg | other | any | 18 | 10 | 10 | gemini-3.5-flash-lite |
| taco-1132.jpg | other | any | 18 | 6 | 10 | gemini-3.5-flash-lite |
| taco-0136.jpg | other | any | 17 | 0 | 1 | gemini-3.5-flash-lite |
| taco-0352.jpg | other | any | 17 | 2 | 2 | gemini-3.5-flash-lite |
| taco-0637.jpg | other | any | 17 | 2 | 2 | gemini-3.5-flash-lite |
| taco-0866.jpg | other | any | 17 | 5 | 5 | gemini-3.5-flash-lite |
| taco-1047.jpg | other | any | 17 | 1 | 2 | gemini-3.5-flash-lite |
| taco-1323.jpg | other | any | 17 | 3 | 3 | gemini-3.5-flash-lite |
| taco-0351.jpg | other | any | 16 | 3 | 3 | gemini-3.5-flash-lite |
| taco-0362.jpg | trash | bin | 38 | 0 | 0 | gemini-3.5-flash-lite |
| taco-1353.jpg | trash | bin | 22 | 0 | 0 | gemini-3.5-flash-lite |
| taco-0455.jpg | trash | bin | 20 | 0 | 0 | gemini-3.5-flash-lite |
| taco-0099.jpg | trash | bin | 13 | 11 | 11 | gemini-3.5-flash-lite |
| taco-1453.jpg | trash | bin | 12 | 0 | 0 | gemini-3.5-flash-lite |
| taco-0098.jpg | trash | bin | 10 | 7 | 7 | gemini-3.5-flash-lite |
| taco-1215.jpg | trash | bin | 9 | 3 | 3 | gemini-3.5-flash-lite |
| taco-0689.jpg | trash | bin | 7 | 4 | 4 | gemini-3.5-flash-lite |
| taco-0409.jpg | trash | bin | 4 | 0 | 0 | gemini-3.5-flash-lite |
| taco-0209.jpg | trash | bin | 3 | 0 | 0 | gemini-3.5-flash-lite |
| taco-0212.jpg | trash | bin | 3 | 1 | 1 | gemini-3.5-flash-lite |
| taco-0454.jpg | trash | bin | 3 | 0 | 0 | gemini-3.5-flash-lite |

Photos: TACO dataset (CC BY 4.0, some photos ODbL via OpenLitterMap). Not stored in this repo; see `scripts/prepare-taco.py`.
