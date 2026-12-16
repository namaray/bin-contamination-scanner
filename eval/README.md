# Binspector evaluation

Measures how well Binspector finds items in a bin photo and judges them, compared with a
**generic baseline**: the same detected items, judged with general recycling knowledge
instead of the city's rules (what a typical "is this recyclable?" app does).

## Add photos

1. Put photos in `eval/images/`. Resize first so they stay under the upload limit:

   ```bash
   mogrify -auto-orient -resize '1600x1600>' -quality 85 eval/images/*.jpg
   ```

   Staged photos work best: fill a bin with items you chose, so you know exactly what is in it.
   Mix clean recyclables with real contaminants (bagged recyclables, greasy boxes, food, film, foam).

2. With `npm run dev` running, open http://localhost:3000/label (dev only).
3. For each photo: **Draft from Binspector**, then fix it. Correct every verdict for every city
   against that city's rules, delete wrong items, and drag on the photo to add items Binspector
   missed. Don't just accept the draft: if you never add missed items, detection recall will
   look perfect when it isn't.
4. Tick **Reviewed** and **Save**. Only reviewed labels are scored.

## Run

```bash
npm run eval
```

Writes `eval/results.md` (tables for the writeup) and `eval/results.json` (per-item detail).

On the free Gemini tier each model allows ~20 requests a day. One photo costs about 5 requests
the first time (1 scan + 3 cities + 1 baseline). Every result is cached, so if the quota runs
out mid-run, run it again later and only the unfinished photos are sent.

## Photos

- `co-mingled-bin.jpg`: "Example of contaminated recycling bin" by quellatizia, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Example_of_contaminated_recycling_bin.jpg
- `tagged-bin.jpg`: ""Contaminated" Recycling bin" by Alan Stanton, CC BY-SA 2.0, https://commons.wikimedia.org/wiki/File:%22Contaminated%22_Recycling_bin.jpg

Labels for these two were drafted by Claude and need a human check.
