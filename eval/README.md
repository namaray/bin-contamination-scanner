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

## Item-finding benchmark on outside data (TACO)

The test above uses our own labels. To check item-finding on data we didn't label, there is
a second benchmark built from [TACO](http://tacodataset.org) (Trash Annotations in Context):
40 cluttered litter photos with about 890 items labeled by the TACO team. TACO says what
each item is, not what a city's rules say about it, so this measures **finding items only**.

```bash
curl -L -o eval/benchmark/taco/annotations.json \
  https://raw.githubusercontent.com/pedropro/TACO/master/data/annotations.json
python3 -P scripts/prepare-taco.py   # downloads and shrinks the photos (not committed)
npm run eval:detect                  # writes eval/benchmark/results.md
```

It costs one request per photo (about 50 in total), and a run stopped by the quota resumes from the cache.
Most TACO photos are litter on the ground, not bins, so they run with the bin-only detection
rules relaxed (`context: "any"`). TACO's rubbish-pile scenes also run with the app's normal
bin instructions for comparison. TACO photos are CC BY 4.0 (some ODbL via OpenLitterMap).
