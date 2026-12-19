"""Builds a small item-finding benchmark from the TACO litter dataset.

TACO (Trash Annotations in Context, http://tacodataset.org, CC BY 4.0 on Zenodo;
some photos are ODbL via OpenLitterMap) labels litter with boxes in COCO format.
TACO labels say what an item is, not what a city's rules say about it, so this
benchmark only tests finding items, not verdicts.

Picks every "Trash" scene with 3+ items (piles of rubbish, the closest thing to
a bin) plus the most cluttered other photos, downloads them, applies EXIF
rotation, shrinks them to 1600px, and writes eval/benchmark/taco/labels.json.
The photos are not committed to the repo; rerun this script to fetch them.

    curl -L -o eval/benchmark/taco/annotations.json \\
      https://raw.githubusercontent.com/pedropro/TACO/master/data/annotations.json
    python3 -P scripts/prepare-taco.py
"""

import collections
import io
import json
import pathlib
import sys
import urllib.request

from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent / "eval" / "benchmark" / "taco"
IMAGES = ROOT / "images"
TRASH_SCENE = 4
N_TRASH_MIN_ITEMS = 3
N_OTHER = 28
N_OTHER_MIN_ITEMS = 6
MAX_SIDE = 1600

ann = json.loads((ROOT / "annotations.json").read_text())
cats = {c["id"]: c["name"] for c in ann["categories"]}
imgs = {i["id"]: i for i in ann["images"]}
by_image = collections.defaultdict(list)
for a in ann["annotations"]:
    by_image[a["image_id"]].append(a)
trash = {s["image_id"] for s in ann["scene_annotations"] if TRASH_SCENE in s["background_ids"]}

# Deterministic choice: most items first, then lowest id.
rank = lambda i: (-len(by_image[i]), i)
chosen_trash = sorted((i for i in trash if len(by_image[i]) >= N_TRASH_MIN_ITEMS), key=rank)
chosen_other = sorted((i for i in by_image if i not in trash and len(by_image[i]) >= N_OTHER_MIN_ITEMS), key=rank)[:N_OTHER]

IMAGES.mkdir(parents=True, exist_ok=True)
out, skipped = [], []
for scene, ids in (("trash", chosen_trash), ("other", chosen_other)):
    for image_id in ids:
        meta = imgs[image_id]
        name = f"taco-{image_id:04d}.jpg"
        target = IMAGES / name
        W, H = meta["width"], meta["height"]
        if not target.exists():
            req = urllib.request.Request(meta["flickr_url"], headers={"User-Agent": "binspector-benchmark/0.1"})
            try:
                raw = urllib.request.urlopen(req, timeout=60).read()
                im = Image.open(io.BytesIO(raw))
            except Exception as err:  # noqa: BLE001 - report and move on
                skipped.append((image_id, f"download failed: {err}"))
                continue
            rotated = ImageOps.exif_transpose(im)
            # Annotations follow the displayed (EXIF-rotated) image; accept either form that matches.
            if rotated.size == (W, H):
                im = rotated
            elif im.size != (W, H):
                skipped.append((image_id, f"size {im.size}/{rotated.size} != annotation {(W, H)}"))
                continue
            im = im.convert("RGB")
            im.thumbnail((MAX_SIDE, MAX_SIDE))
            im.save(target, "JPEG", quality=85)
            print(f"  saved {name} ({len(raw) // 1024} KB original)")

        items = []
        for a in by_image[image_id]:
            x, y, w, h = a["bbox"]
            items.append({
                "label": cats[a["category_id"]],
                # Same convention as the app: [ymin, xmin, ymax, xmax], normalized 0-1000.
                "box": [round(y / H * 1000), round(x / W * 1000), round((y + h) / H * 1000), round((x + w) / W * 1000)],
                "areaFrac": round(a["area"] / (W * H), 6),
            })
        out.append({
            "image": name,
            "tacoId": image_id,
            "scene": scene,
            "license": meta["license"] or "CC BY 4.0 (TACO)",
            "source": meta["flickr_url"],
            "items": items,
        })

(ROOT / "labels.json").write_text(json.dumps(out, indent=1) + "\n")
print(f"\n{len(out)} images ({sum(o['scene'] == 'trash' for o in out)} trash scenes), "
      f"{sum(len(o['items']) for o in out)} labeled items -> {ROOT / 'labels.json'}")
for image_id, why in skipped:
    print(f"  skipped {image_id}: {why}", file=sys.stderr)
