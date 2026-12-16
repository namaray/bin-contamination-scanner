# Binspector evaluation

Run 2026-12-16 22:45 UTC · 2 of 2 reviewed photos scored

Cities: San Francisco, New York City, Toronto
Models: detect: gemini-3.5-flash, rules: gemini-3.5-flash-lite, baseline: gemini-3.5-flash-lite

## Finding items

| | |
|---|---|
| Labeled items | 7 |
| Items detected | 7 |
| Recall (labeled items found) | 100% |
| Precision (detections that are real items) | 100% |

An item counts as found when a detected box overlaps its labeled box (IoU ≥ 0.3).

## Verdicts: city rules vs. generic recycling advice

Both columns judge the **same detected items**. The baseline uses general recycling knowledge, like a typical "is this recyclable?" app; Binspector uses the city's own rules. Scored on each found item × city (21 pairs).

| | Binspector | Generic baseline |
|---|---|---|
| Exact verdict correct | 76% | 57% |
| Problems caught (fix or contaminant) | 77% | 100% |
| Flags that were real problems | 91% | 62% |
| Contaminants caught | 63% | 100% |
| Correct where cities disagree | 50% (6) | 50% (6) |
| Answered “not covered” | 10% | 0% |
| Contamination-rate error per photo (mean) | 15.3 pts | 4.2 pts |

End to end (missed items count as missed problems): Binspector caught **77%** of 13 labeled problems.

"Where cities disagree" covers items whose correct verdict differs between cities. A generic answer cannot be right in every city for those.

## Per photo

| Photo | Labeled | Detected | Found |
|---|---|---|---|
| co-mingled-bin.jpg | 3 | 3 | 3 |
| tagged-bin.jpg | 4 | 4 | 4 |
