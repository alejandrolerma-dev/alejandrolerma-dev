# /// script
# dependencies = ["pillow"]
# ///
"""Turn assets/dormeet-icon.png into the animated ASCII art at assets/ascii.svg.

Run: uv run scripts/make-ascii.py
"""
from PIL import Image

SRC, OUT = "assets/dormeet-icon.png", "assets/ascii.svg"
COLS, ROWS = 72, 45            # 9px x 14.4px cells -> 648 x 648 art
CELL_W, CELL_H, PAD = 9, 14.4, 12
SIZE = 672

# Palette classes sampled from the icon
CLASSES = {"bg": (240, 242, 245), "light": (108, 180, 228), "navy": (10, 31, 63)}
# How each class is drawn on the profile (works on dark and light GitHub themes)
INK = {"body": "#3b82f6", "ring": "#6cb4e4", "hole": "#6cb4e4"}
BODY_CHARS = "DORMEET"         # the D is literally written with the name
RING_CHARS = ":.:-"


def nearest(rgb):
    return min(CLASSES, key=lambda k: sum((a - b) ** 2 for a, b in zip(rgb, CLASSES[k])))


img = Image.open(SRC).convert("RGB")
# Crop to the logo's bounding box (non-background pixels), keep it square.
w, h = img.size
px = img.load()
xs, ys = [], []
for y in range(0, h, 4):
    for x in range(0, w, 4):
        if nearest(px[x, y]) != "bg":
            xs.append(x); ys.append(y)
x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
side = int(max(x1 - x0, y1 - y0) * 1.06)
cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
box = (cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2)
art = img.crop(box).resize((COLS * 4, ROWS * 4), Image.LANCZOS)
ap = art.load()

# Classify each cell by majority vote of a 4x4 sample, keep coverage for soft edges.
grid, cover = [], []
for r in range(ROWS):
    row, cov = [], []
    for c in range(COLS):
        votes = {}
        for dy in range(4):
            for dx in range(4):
                k = nearest(ap[c * 4 + dx, r * 4 + dy])
                votes[k] = votes.get(k, 0) + 1
        k = max(votes, key=votes.get)
        row.append(k); cov.append(votes[k] / 16)
    grid.append(row); cover.append(cov)

# Split "light" into the outer ring vs. the hole inside the D (flood fill from outside).
outside = [[False] * COLS for _ in range(ROWS)]
stack = [(r, c) for r in range(ROWS) for c in (0, COLS - 1)] + [(r, c) for c in range(COLS) for r in (0, ROWS - 1)]
while stack:
    r, c = stack.pop()
    if 0 <= r < ROWS and 0 <= c < COLS and not outside[r][c] and grid[r][c] != "navy":
        outside[r][c] = True
        stack += [(r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)]


def cell(r, c):
    k = grid[r][c]
    if k == "bg":
        return " ", None
    if k == "navy":
        ch = BODY_CHARS[(r * 3 + c) % len(BODY_CHARS)] if cover[r][c] > 0.6 else ":"
        return ch, "body"
    if outside[r][c]:          # outer light-blue ring
        ch = RING_CHARS[(r + c) % len(RING_CHARS)] if cover[r][c] > 0.6 else "."
        return ch, "ring"
    return ("." if (r + c) % 3 == 0 else " "), "hole"


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


lines = []
for r in range(ROWS):
    spans, cur, buf = [], None, ""
    for c in range(COLS):
        ch, kind = cell(r, c)
        if kind != cur and buf:
            spans.append((cur, buf)); buf = ""
        cur = kind if kind else cur if ch == " " and cur else kind
        buf += ch
    if buf:
        spans.append((cur, buf))
    body = "".join(f'<tspan class="{k}">{esc(t)}</tspan>' if k else esc(t) for k, t in spans)
    y = round(PAD + 10.2 + r * CELL_H, 1)
    lines.append(
        f'<text x="{PAD}" y="{y}" xml:space="preserve" textLength="{COLS * CELL_W}" '
        f'lengthAdjust="spacingAndGlyphs" style="animation-delay:{r * 0.06:.2f}s">{body}</text>'
    )

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}" width="{SIZE}" height="{SIZE}" role="img" aria-label="Dormeet logo in animated ASCII art">
<style>
text{{font-family:ui-monospace,'SFMono-Regular',Menlo,monospace;font-size:12px;font-weight:700;opacity:0;animation:reveal 1.2s ease-out forwards}}
.body{{fill:{INK["body"]};animation:glow 4s ease-in-out 3.5s infinite}}
.ring{{fill:{INK["ring"]}}}
.hole{{fill:{INK["hole"]};opacity:.35}}
@keyframes reveal{{from{{opacity:0;transform:translateY(-4px)}}to{{opacity:1;transform:none}}}}
@keyframes glow{{0%,100%{{fill:{INK["body"]}}}50%{{fill:#60a5fa}}}}
@media (prefers-reduced-motion:reduce){{text{{animation:none;opacity:1}}.body{{animation:none}}}}
</style>
{chr(10).join(lines)}
</svg>
'''
open(OUT, "w").write(svg)
print(f"wrote {OUT}: {COLS}x{ROWS}")
for r in range(ROWS):
    print("".join(cell(r, c)[0] for c in range(COLS)))
