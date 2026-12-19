## Inspiration

Most recycling apps answer one question about one item: *is this recyclable?* But that isn't where recycling goes wrong. It goes wrong in the bin: a bag of bottles tied shut, a greasy pizza box, a coffee cup with the lid on, food scraps tipped in on top. A few wrong items can contaminate everything around them, and contaminated loads can end up in landfill instead of being recycled.

The second problem is that "recyclable" depends on where you live. While building this I found that Toronto now accepts plastic grocery bags in its Blue Bin, while New York City bans them as soft plastics. NYC rejects foam takeout containers, and Toronto accepts them. A generic answer can't be right in every city, so residents guess. That guessing has a name, *wishcycling*.

I wanted a tool that checks the whole bin before it goes out, using the rules of the city you actually live in.

## What it does

**Binspector** checks your whole recycling bin from one photo.

1. **Take one photo of the open bin.** Binspector outlines every item and notes its material and condition: greasy, food residue, cap on, bagged, liquid inside.
2. **Check each item against your city's official rules.** Every item gets a verdict: **OK**, **needs a fix** (with the fix, like "empty the bottles out of the bag"), **contaminant** (and where it goes instead), or **not covered** when the city's guide doesn't say.
3. **See the evidence.** Every verdict quotes the exact line from the city's guide that it relies on, with a link to the source.
4. **Switch cities.** The same photo gets different verdicts under San Francisco, New York City or Toronto rules, because the rules really are different.
5. **Add any city.** Paste a link to your city's recycling guide (PDF or web page) and Binspector turns it into a rule set.

It also gives a contamination score for the bin, so you can fix problems before pickup.

## How I built it

- **Next.js 16 and TypeScript** for the app and API routes, with Tailwind CSS for the interface. It runs in a phone browser, so you can photograph a bin straight from the camera.
- **Gemini vision for finding items.** One call returns every item with a bounding box, material and condition as structured JSON. On a test image with known shapes, the boxes were within 0.2% of the true positions.
- **A separate rule check.** A second, text-only call judges the detected items against the city's rules. Because detection runs once per photo, switching cities only reruns the cheap rule check.
- **Rules from official guides.** I import each city's guide with `unpdf` for PDFs and plain HTML parsing for web pages. The model extracts rules, and **I keep a rule only if its quote appears word for word in the source text**. The model can't invent a rule, and every citation can be checked.
- **Citation checks on every verdict.** The rule check may only cite rule ids from the city's list. Unknown ids are removed, and a verdict left without a valid citation becomes "not covered" instead of a guess.
- **Built for the free tier.** Each Gemini model allows about 20 free requests a day. Binspector tries a chain of models, skips any whose daily quota is used up, and caches every result on disk, so the same photo or city check never costs twice. Sample scans come with precomputed results, so anyone can try the app without using quota.

## Testing it

I built two evaluations.

**Finding items, on outside data.** I ran Binspector on 40 cluttered photos from the TACO litter dataset, with 892 items labeled by the TACO team rather than by me:

| Item size | Found |
|---|---|
| Large (bottles, boxes, bags) | **89%** |
| Small (cans, cups, wrappers) | **63%** |
| Tiny (cigarette butts, caps, fragments) | 12% |

88% of its detections matched a labeled item. It reliably finds the items that contaminate a bin, and misses the tiny litter a bin photo rarely needs.

**Verdicts: city rules vs. generic advice.** I built a labeling tool and compared Binspector with a baseline that sees the same items but uses general recycling knowledge, like a typical recycling app. On an early set of 2 photos (21 item-city verdicts), Binspector got **76%** of verdicts exactly right versus **57%**, and **91%** of its warnings were real problems versus **62%**. The baseline flags almost everything: it catches every contaminant but cries wolf. That set is far too small to be a result, and I'm treating it as a smoke test while I label more photos.

## Challenges I ran into

- **Free-tier limits.** Each model allows about 20 requests a day, and the best vision model was often overloaded. I rebuilt the model client around fallback chains, deadlines and caching so the app degrades gracefully instead of hanging.
- **Making citations trustworthy.** Language models paraphrase. Checking every quote against the source text meant dropping some rules: 6 across the three preloaded cities. In return, every rule that remains is real.
- **Incomplete guides.** San Francisco's printed guide never mentions plastic bags or foam. Instead of filling the gap with general knowledge, Binspector says "not covered". That's honest, but it shows how much official guides leave out.
- **Real photos are messy.** In one test photo the detector listed the council's "cannot collect" tag stuck on the lid as an item in the bin. I tightened the instructions to ignore the bin itself, its lid, liner and anything stuck to it.
- **Judgment errors.** The evaluation found that Binspector sometimes treats a bag of rubbish as "take the recyclables out of the bag" instead of a contaminant. I found it because I measured, and it's next on the list.

## Accomplishments that I'm proud of

- Every verdict is backed by a quote you can check in the city's own guide.
- The city switch: one photo, three cities, three different sets of verdicts.
- Honest numbers, including the weaknesses, on data I didn't label myself.
- It works on the free tier, and the sample scans work even when the daily quota runs out.

## What I learned

- Recycling rules differ far more between cities than I expected, and that is the core problem.
- Grounding a model in real documents and refusing to answer without a source beats asking it to "know" the answer.
- Measuring early changes what you build. The evaluation found a real error that demos never would have.

## What's next for Binspector

- **Fix the bag-of-rubbish error** and grow the labeled test set with staged bins of known contents.
- **A view for building managers.** Apartment buildings can be charged for contaminated bins. A dashboard showing "Building A: 18% contaminated, mostly plastic bags" and a generated sign for the bin room gives the tool a paying customer.
- **An inspector mode** for cities that tag contaminated carts at the curb, replacing clipboards with one photo per cart.
- **More cities**, imported straight from their official guides.
