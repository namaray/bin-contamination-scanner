"""Composes Binspector logo options from open-licensed icons.

Icon shapes are copied from Lucide (ISC) and Tabler Icons (MIT); see
source-icons/LICENSE-*.txt. All icons use a 24x24 grid, scaled into a 96x96 mark.

    python3 -P design/logo/build_logos.py
"""

import pathlib

OUT = pathlib.Path(__file__).resolve().parent
GREEN = "#0f3d2e"
MINT = "#6ee7b7"
LEAF = "#1f8a5b"
RED = "#ff5a4f"
CREAM = "#f6f5f0"

# Lucide (ISC)
TRASH2 = ['<path d="M3 6h18"/>', '<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>', '<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>']
TRASH2_LINES = ['<path d="M10 11v6"/>', '<path d="M14 11v6"/>']
SEARCH = ['<path d="m21 21-4.34-4.34"/>', '<circle cx="11" cy="11" r="8"/>']
SCAN = ['<path d="M3 7V5a2 2 0 0 1 2-2h2"/>', '<path d="M17 3h2a2 2 0 0 1 2 2v2"/>', '<path d="M21 17v2a2 2 0 0 1-2 2h-2"/>', '<path d="M7 21H5a2 2 0 0 1-2-2v-2"/>']
EYE = ['<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/>', '<circle cx="12" cy="12" r="3"/>']
CHECK = ['<path d="M20 6 9 17l-5-5"/>']
# Tabler (MIT)
TRASH_T = ['<path d="M4 7l16 0"/>', '<path d="M10 11l0 6"/>', '<path d="M14 11l0 6"/>', '<path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"/>', '<path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"/>']
RECYCLE_T = ['<path d="M12 17l-2 2l2 2"/>', '<path d="M10 19h9a2 2 0 0 0 1.75 -2.75l-.55 -1"/>', '<path d="M8.536 11l-.732 -2.732l-2.732 .732"/>', '<path d="M7.804 8.268l-4.5 7.794a2 2 0 0 0 1.506 2.89l1.141 .024"/>', '<path d="M15.464 11l2.732 .732l.732 -2.732"/>', '<path d="M18.196 11.732l-4.5 -7.794a2 2 0 0 0 -3.256 -.14l-.591 .976"/>']


def g(shapes, color, px, scale, tx, ty):
    """Places icon shapes at (tx, ty) with a given scale; px is the drawn stroke width in pixels."""
    return (
        f'<g transform="translate({tx:g} {ty:g}) scale({scale:g})" fill="none" stroke="{color}" '
        f'stroke-width="{px / scale:.3g}" stroke-linecap="round" stroke-linejoin="round">{"".join(shapes)}</g>'
    )


def centered(shapes, color, px, scale, cx, cy, icx=12, icy=12):
    return g(shapes, color, px, scale, cx - icx * scale, cy - icy * scale)


def mark(body, bg):
    tile = f'<rect width="96" height="96" rx="22" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">{tile}{body}</svg>'


def lens(color):
    # Magnifier glass; lens centre at (43, 43), radius 24.
    return g(SEARCH, color, 6.5, 3, 10, 10)


OPTIONS = {}

# 1. Lens: bin inside a magnifier.
def opt_lens(fg, accent, bg):
    return mark(lens(accent) + centered(TRASH2 + TRASH2_LINES, fg, 3.2, 1.15, 43, 43), bg)

# 2. Scan frame: bin in camera scan corners, one item flagged in red like the app.
def opt_scan(fg, accent, bg):
    flag = f'<rect x="47" y="49" width="22" height="22" rx="4" fill="none" stroke="{RED}" stroke-width="4.5"/>'
    return mark(centered(SCAN, accent, 6, 3.5, 48, 48) + centered(TRASH_T, fg, 4, 2, 44, 50) + flag, bg)

# 3. Watchful bin: a bin with an eye.
def opt_eye(fg, accent, bg):
    return mark(centered(TRASH2, fg, 5, 2.55, 48, 48) + centered(EYE, accent, 4.2, 0.9, 48, 54), bg)

# 4. Recycle lens: recycling arrows inside a magnifier.
def opt_recycle(fg, accent, bg):
    return mark(lens(accent) + centered(RECYCLE_T, fg, 3.4, 1.2, 43, 42), bg)

# 5. Approved bin: a bin with a check.
def opt_check(fg, accent, bg):
    return mark(centered(TRASH2, fg, 5, 2.55, 48, 48) + centered(CHECK, accent, 6, 1.15, 48, 55, 12, 11.5), bg)


VARIANTS = {
    "lens": opt_lens,
    "scan": opt_scan,
    "eye": opt_eye,
    "recycle": opt_recycle,
    "check": opt_check,
}

for name, fn in VARIANTS.items():
    (OUT / f"option-{name}-dark.svg").write_text(fn("#ffffff", MINT, GREEN))
    (OUT / f"option-{name}-light.svg").write_text(fn(GREEN, LEAF, CREAM))

# 6. The wordmark ("o" drawn as a lens) is mocked up in HTML for now; outline it once chosen.

print("\n".join(sorted(p.name for p in OUT.glob("option-*.svg"))))
